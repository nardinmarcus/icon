#!/usr/bin/env python3
"""Create and verify a fail-closed deployment artifact manifest."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import errno
import hashlib
import hmac
import json
import os
import re
import secrets
import stat
import sys
from typing import Callable, NoReturn
import unicodedata


FORMAT_VERSION = "namoo-deploy-artifact-manifest-v2"
READ_CHUNK_BYTES = 1024 * 1024
STAGING_PROFILES = {
    "generic-artifact",
    "static-netlify",
    "static-pages",
    "static-vercel",
}
HARD_LIMITS = {
    "max_entries": 1_000_000,
    "max_files": 1_000_000,
    "max_directories": 250_000,
    "max_depth": 256,
    "max_file_bytes": 8 * 1024 * 1024 * 1024,
    "max_total_bytes": 64 * 1024 * 1024 * 1024,
    "max_manifest_records": 1_000_000,
    "max_manifest_bytes": 64 * 1024 * 1024,
}
SAFE_OUTPUT_NAME = re.compile(r"\A[A-Za-z0-9][A-Za-z0-9._-]*\Z")
BIDI_CONTROL_CODEPOINTS = {
    0x061C,
    0x200E,
    0x200F,
    *range(0x202A, 0x202F),
    *range(0x2066, 0x206A),
}

TestHook = Callable[[str, str], None]


class ArtifactBlocked(RuntimeError):
    """A fixed, non-sensitive reason why exact artifact proof stopped."""

    def __init__(self, reason_code: str) -> None:
        super().__init__(reason_code)
        self.reason_code = reason_code


@dataclass(frozen=True)
class ResourceLimits:
    max_entries: int
    max_files: int
    max_directories: int
    max_depth: int
    max_file_bytes: int
    max_total_bytes: int
    max_manifest_records: int
    max_manifest_bytes: int

    def __post_init__(self) -> None:
        for name, hard_limit in HARD_LIMITS.items():
            value = getattr(self, name)
            if isinstance(value, bool) or not isinstance(value, int) or not 0 < value <= hard_limit:
                _blocked("LIMITS_INVALID")

    def canonical_bytes(self) -> bytes:
        return json.dumps(
            {name: getattr(self, name) for name in sorted(HARD_LIMITS)},
            allow_nan=False,
            ensure_ascii=True,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("ascii")

    def sha256(self) -> str:
        return hashlib.sha256(self.canonical_bytes()).hexdigest()


@dataclass
class ResourceState:
    entry_count: int = 0
    file_count: int = 0
    directory_count: int = 0
    total_bytes: int = 0
    manifest_record_count: int = 0


@dataclass(frozen=True)
class Snapshot:
    manifest_sha256: str
    manifest_bytes: int
    limits_sha256: str
    entry_count: int
    file_count: int
    directory_count: int
    total_bytes: int
    manifest_record_count: int
    snapshot_name: str = ""
    snapshot_layout: str = "root"
    staging_profile: str = "generic-artifact"


@dataclass(frozen=True)
class Verification:
    matches: bool
    status: str
    snapshot: Snapshot


def _blocked(reason_code: str) -> NoReturn:
    raise ArtifactBlocked(reason_code)


def _stat_identity(metadata: os.stat_result) -> tuple[int, int, int, int, int, int]:
    return (
        metadata.st_dev,
        metadata.st_ino,
        metadata.st_mode,
        metadata.st_size,
        metadata.st_mtime_ns,
        metadata.st_ctime_ns,
    )


def _path_component_identity(metadata: os.stat_result) -> tuple[int, int, int]:
    """Bind an ancestor component without treating unrelated children as drift."""
    return (stat.S_IFMT(metadata.st_mode), metadata.st_dev, metadata.st_ino)


def _sealed_mode(metadata: os.stat_result) -> int:
    if stat.S_ISDIR(metadata.st_mode):
        return 0o500
    return 0o500 if stat.S_IMODE(metadata.st_mode) & 0o111 else 0o400


def _validate_component(name: str) -> None:
    if not name or name in {".", ".."}:
        _blocked("PATH_UNSAFE")
    try:
        name.encode("utf-8", "strict")
    except UnicodeEncodeError:
        _blocked("PATH_UNSAFE")
    if unicodedata.normalize("NFC", name) != name:
        _blocked("PATH_UNSAFE")
    if name != name.strip(" ") or name.endswith(".") or "\\" in name:
        _blocked("PATH_UNSAFE")
    for character in name:
        codepoint = ord(character)
        category = unicodedata.category(character)
        if (
            codepoint < 0x20
            or codepoint == 0x7F
            or codepoint in BIDI_CONTROL_CODEPOINTS
            or category in {"Cf", "Cs", "Zl", "Zp"}
        ):
            _blocked("PATH_UNSAFE")


def _snapshot_layout_components(snapshot_layout: str) -> list[str]:
    if snapshot_layout == "root":
        return []
    if (
        not snapshot_layout
        or os.path.isabs(snapshot_layout)
        or os.path.normpath(snapshot_layout) != snapshot_layout
    ):
        _blocked("SNAPSHOT_LAYOUT_INVALID")
    components = snapshot_layout.split("/")
    for component in components:
        _validate_component(component)
    return components


def _validate_staging_profile(staging_profile: str, snapshot_layout: str) -> None:
    if staging_profile not in STAGING_PROFILES:
        _blocked("STAGING_PROFILE_INVALID")
    required_layouts = {
        "static-pages": "static",
        "static-netlify": "static",
        "static-vercel": ".vercel/output",
    }
    required_layout = required_layouts.get(staging_profile)
    if required_layout is not None and snapshot_layout != required_layout:
        _blocked("SNAPSHOT_LAYOUT_INVALID")


def _validate_staging_path(staging_profile: str, relative_path: str) -> None:
    components = relative_path.split("/")
    if staging_profile in {"static-pages", "static-netlify"}:
        if components[0] != "static":
            _blocked("IMPLICIT_PROVIDER_INPUT")
        content_top = components[1] if len(components) > 1 else ""
        if staging_profile == "static-pages" and content_top in {
            "functions",
            "package.json",
            "wrangler.json",
            "wrangler.jsonc",
            "wrangler.toml",
            "_routes.json",
            "_worker.js",
        }:
            _blocked("IMPLICIT_PROVIDER_INPUT")
        if staging_profile == "static-netlify" and content_top in {
            ".netlify",
            "functions",
            "netlify",
            "netlify.toml",
            "package.json",
            "plugins",
        }:
            _blocked("IMPLICIT_PROVIDER_INPUT")
    if staging_profile == "static-vercel":
        if components[0] != ".vercel":
            _blocked("IMPLICIT_PROVIDER_INPUT")
        if len(components) > 1 and components[1] != "output":
            _blocked("IMPLICIT_PROVIDER_INPUT")
        if len(components) > 2 and components[2] == "functions":
            _blocked("IMPLICIT_PROVIDER_INPUT")


def _validated_sorted_names(names: list[str]) -> list[str]:
    collision_keys: dict[str, str] = {}
    for name in names:
        collision_key = name.casefold()
        if collision_key in collision_keys and collision_keys[collision_key] != name:
            _blocked("PATH_AMBIGUOUS")
        collision_keys[collision_key] = name
    names.sort(key=lambda value: value.encode("utf-8"))
    return names


def _bounded_sorted_directory_names(
    directory_fd: int,
    relative_directory: str,
    state: ResourceState,
    limits: ResourceLimits,
    test_hook: TestHook | None,
    *,
    count_entries: bool,
) -> list[str]:
    names: list[str] = []
    try:
        with os.scandir(directory_fd) as iterator:
            for directory_entry in iterator:
                if len(names) >= limits.max_entries:
                    _blocked("ENTRY_LIMIT")
                if count_entries:
                    if state.entry_count >= limits.max_entries:
                        _blocked("ENTRY_LIMIT")
                    state.entry_count += 1
                name = directory_entry.name
                _validate_component(name)
                names.append(name)
    except ArtifactBlocked:
        raise
    except OSError:
        _blocked("DIRECTORY_DRIFT")
    if test_hook is not None:
        test_hook("directory_sort_started", relative_directory)
    return _validated_sorted_names(names)


def _manifest_header(
    limits: ResourceLimits,
    snapshot_layout: str,
    staging_profile: str,
) -> bytes:
    return (
        b'{"format":'
        + json.dumps(FORMAT_VERSION, separators=(",", ":")).encode("ascii")
        + b',"limits":'
        + limits.canonical_bytes()
        + b',"limits_sha256":"'
        + limits.sha256().encode("ascii")
        + b'","snapshot_layout":'
        + json.dumps(snapshot_layout, separators=(",", ":")).encode("ascii")
        + b',"staging_profile":'
        + json.dumps(staging_profile, separators=(",", ":")).encode("ascii")
        + b',"envelope_root_mode":320'
        + b',"entries":['
    )


class _ManifestWriter:
    def __init__(
        self,
        file_fd: int,
        limits: ResourceLimits,
        snapshot_layout: str,
        staging_profile: str,
    ) -> None:
        self.file_fd = file_fd
        self.limits = limits
        self.digest = hashlib.sha256()
        self.size = 0
        self.first_record = True
        self.snapshot_layout = snapshot_layout
        self.staging_profile = staging_profile

    def _write(self, content: bytes) -> None:
        if self.size + len(content) > self.limits.max_manifest_bytes:
            _blocked("MANIFEST_BYTES_LIMIT")
        offset = 0
        while offset < len(content):
            written = os.write(self.file_fd, content[offset:])
            if written <= 0:
                _blocked("OUTPUT_WRITE_FAILED")
            offset += written
        self.digest.update(content)
        self.size += len(content)

    def start(self) -> None:
        self._write(
            _manifest_header(
                self.limits,
                self.snapshot_layout,
                self.staging_profile,
            )
        )

    def write_record(
        self,
        record: dict[str, object],
        relative_path: str,
        state: ResourceState,
        test_hook: TestHook | None,
    ) -> None:
        if state.manifest_record_count >= self.limits.max_manifest_records:
            _blocked("MANIFEST_RECORD_LIMIT")
        encoded = json.dumps(
            record,
            allow_nan=False,
            ensure_ascii=True,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("utf-8")
        self._write((b"" if self.first_record else b",") + encoded)
        self.first_record = False
        state.manifest_record_count += 1
        if test_hook is not None:
            test_hook("manifest_record_written", relative_path)

    def finish(self, state: ResourceState) -> None:
        receipt = {
            "directory_count": state.directory_count,
            "entry_count": state.entry_count,
            "file_count": state.file_count,
            "manifest_record_count": state.manifest_record_count,
            "total_bytes": state.total_bytes,
        }
        self._write(
            b'],"receipt":'
            + json.dumps(
                receipt,
                allow_nan=False,
                ensure_ascii=True,
                separators=(",", ":"),
                sort_keys=True,
            ).encode("ascii")
            + b"}\n"
        )


def _relative_path(parent: str, name: str) -> str:
    return f"{parent}/{name}" if parent else name


def _open_flags(*, directory: bool = False) -> int:
    required = ("O_NOFOLLOW", "O_CLOEXEC", "O_NONBLOCK")
    if directory:
        required += ("O_DIRECTORY",)
    if any(not hasattr(os, flag) for flag in required):
        _blocked("PLATFORM_UNSUPPORTED")
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC
    if directory:
        flags |= os.O_DIRECTORY
    else:
        flags |= os.O_NONBLOCK
    return flags


def _absolute_directory_components(
    directory: str | os.PathLike[str],
    invalid_reason: str,
) -> tuple[str, list[str]]:
    raw_path = os.fspath(directory)
    if not isinstance(raw_path, str) or not os.path.isabs(raw_path):
        _blocked(invalid_reason)
    if raw_path == "/" or raw_path.endswith("/") or os.path.normpath(raw_path) != raw_path:
        _blocked(invalid_reason)
    components = raw_path.split("/")[1:]
    if not components:
        _blocked(invalid_reason)
    for component in components:
        _validate_component(component)
    return raw_path, components


def _open_absolute_directory_no_symlinks(
    directory: str | os.PathLike[str],
    *,
    invalid_reason: str,
    drift_reason: str,
) -> tuple[str, int, os.stat_result]:
    """Open every absolute-path component through dirfds without following links."""
    absolute_path, components = _absolute_directory_components(directory, invalid_reason)
    try:
        current_fd = os.open("/", _open_flags(directory=True))
    except OSError:
        _blocked(invalid_reason)
    try:
        opened = os.fstat(current_fd)
        for component in components:
            try:
                observed = os.lstat(component, dir_fd=current_fd)
            except OSError:
                _blocked(invalid_reason)
            if stat.S_ISLNK(observed.st_mode) or not stat.S_ISDIR(observed.st_mode):
                _blocked(invalid_reason)
            try:
                next_fd = os.open(component, _open_flags(directory=True), dir_fd=current_fd)
            except OSError:
                _blocked(drift_reason)
            next_opened = os.fstat(next_fd)
            if _path_component_identity(observed) != _path_component_identity(next_opened):
                os.close(next_fd)
                _blocked(drift_reason)
            os.close(current_fd)
            current_fd = next_fd
            opened = next_opened
        return absolute_path, current_fd, opened
    except BaseException:
        os.close(current_fd)
        raise


def _read_regular_file(
    directory_fd: int,
    name: str,
    relative_path: str,
    observed: os.stat_result,
    root_device: int,
    state: ResourceState,
    limits: ResourceLimits,
    test_hook: TestHook | None,
    snapshot_directory_fd: int | None,
) -> tuple[int, str, int]:
    if observed.st_dev != root_device or observed.st_nlink != 1:
        _blocked("NODE_EXTERNAL_ALIAS")
    if observed.st_size > limits.max_file_bytes:
        _blocked("FILE_SIZE_LIMIT")
    if state.total_bytes + observed.st_size > limits.max_total_bytes:
        _blocked("TOTAL_BYTES_LIMIT")
    if test_hook is not None:
        test_hook("file_open_started", relative_path)
    try:
        file_fd = os.open(name, _open_flags(), dir_fd=directory_fd)
    except OSError:
        _blocked("FILE_DRIFT")
    snapshot_fd: int | None = None
    try:
        before = os.fstat(file_fd)
        if not stat.S_ISREG(before.st_mode):
            _blocked("NODE_SPECIAL")
        if _stat_identity(before) != _stat_identity(observed):
            _blocked("FILE_DRIFT")
        if before.st_size > limits.max_file_bytes:
            _blocked("FILE_SIZE_LIMIT")
        if state.total_bytes + before.st_size > limits.max_total_bytes:
            _blocked("TOTAL_BYTES_LIMIT")

        if snapshot_directory_fd is not None:
            snapshot_flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
            if hasattr(os, "O_NOFOLLOW"):
                snapshot_flags |= os.O_NOFOLLOW
            if hasattr(os, "O_CLOEXEC"):
                snapshot_flags |= os.O_CLOEXEC
            try:
                snapshot_fd = os.open(
                    name,
                    snapshot_flags,
                    0o600,
                    dir_fd=snapshot_directory_fd,
                )
            except OSError:
                _blocked("SNAPSHOT_CREATE_FAILED")
            os.fchmod(snapshot_fd, 0o600)

        digest = hashlib.sha256()
        computed_size = 0
        remaining = before.st_size
        if test_hook is not None:
            test_hook("file_read_started", relative_path)
        while remaining:
            block = os.read(file_fd, min(READ_CHUNK_BYTES, remaining))
            if not block:
                _blocked("FILE_DRIFT")
            digest.update(block)
            if snapshot_fd is not None:
                offset = 0
                while offset < len(block):
                    written = os.write(snapshot_fd, block[offset:])
                    if written <= 0:
                        _blocked("SNAPSHOT_WRITE_FAILED")
                    offset += written
            computed_size += len(block)
            remaining -= len(block)

        if test_hook is not None:
            test_hook("file_read", relative_path)

        after = os.fstat(file_fd)
        try:
            path_after = os.lstat(name, dir_fd=directory_fd)
        except OSError:
            _blocked("FILE_DRIFT")
        if (
            _stat_identity(before) != _stat_identity(after)
            or _stat_identity(before) != _stat_identity(path_after)
            or computed_size != before.st_size
        ):
            _blocked("FILE_DRIFT")
        state.total_bytes += computed_size
        if snapshot_fd is not None:
            os.fsync(snapshot_fd)
            os.fchmod(snapshot_fd, _sealed_mode(before))
        return computed_size, digest.hexdigest(), _sealed_mode(before)
    finally:
        if snapshot_fd is not None:
            os.close(snapshot_fd)
        os.close(file_fd)


def _scan_directory(
    directory_fd: int,
    relative_directory: str,
    depth: int,
    writer: _ManifestWriter,
    state: ResourceState,
    limits: ResourceLimits,
    root_device: int,
    test_hook: TestHook | None,
    staging_profile: str,
    snapshot_directory_fd: int | None = None,
    require_sealed_modes: bool = False,
) -> None:
    before = os.fstat(directory_fd)
    if not stat.S_ISDIR(before.st_mode):
        _blocked("NODE_SPECIAL")
    if require_sealed_modes and stat.S_IMODE(before.st_mode) != 0o500:
        _blocked("SNAPSHOT_MODE")
    names_before = _bounded_sorted_directory_names(
        directory_fd,
        relative_directory,
        state,
        limits,
        test_hook,
        count_entries=True,
    )

    if test_hook is not None:
        test_hook("directory_listed", relative_directory)

    for name in names_before:
        relative_path = _relative_path(relative_directory, name)
        entry_depth = depth + 1
        if entry_depth > limits.max_depth:
            _blocked("DEPTH_LIMIT")
        if state.manifest_record_count >= limits.max_manifest_records:
            _blocked("MANIFEST_RECORD_LIMIT")
        _validate_staging_path(staging_profile, relative_path)
        try:
            observed = os.lstat(name, dir_fd=directory_fd)
        except OSError:
            _blocked("DIRECTORY_DRIFT")

        if stat.S_ISLNK(observed.st_mode):
            _blocked("NODE_SYMLINK")
        if observed.st_dev != root_device:
            _blocked("NODE_CROSS_DEVICE")
        if stat.S_ISDIR(observed.st_mode):
            if require_sealed_modes and stat.S_IMODE(observed.st_mode) != 0o500:
                _blocked("SNAPSHOT_MODE")
            if state.directory_count >= limits.max_directories:
                _blocked("DIRECTORY_COUNT_LIMIT")
            state.directory_count += 1
            if test_hook is not None:
                test_hook("directory_open_started", relative_path)
            snapshot_child_fd: int | None = None
            try:
                child_fd = os.open(name, _open_flags(directory=True), dir_fd=directory_fd)
            except OSError:
                _blocked("DIRECTORY_DRIFT")
            try:
                opened = os.fstat(child_fd)
                if _stat_identity(opened) != _stat_identity(observed):
                    _blocked("DIRECTORY_DRIFT")
                if snapshot_directory_fd is not None:
                    try:
                        os.mkdir(name, 0o700, dir_fd=snapshot_directory_fd)
                        snapshot_child_fd = os.open(
                            name,
                            _open_flags(directory=True),
                            dir_fd=snapshot_directory_fd,
                        )
                    except OSError:
                        _blocked("SNAPSHOT_CREATE_FAILED")
                writer.write_record(
                    {
                        "mode": _sealed_mode(opened),
                        "path": relative_path,
                        "type": "directory",
                    },
                    relative_path,
                    state,
                    test_hook,
                )
                _scan_directory(
                    child_fd,
                    relative_path,
                    entry_depth,
                    writer,
                    state,
                    limits,
                    root_device,
                    test_hook,
                    staging_profile,
                    snapshot_child_fd,
                    require_sealed_modes,
                )
                if snapshot_child_fd is not None:
                    os.fsync(snapshot_child_fd)
                    os.fchmod(snapshot_child_fd, _sealed_mode(opened))
                try:
                    path_after = os.lstat(name, dir_fd=directory_fd)
                except OSError:
                    _blocked("DIRECTORY_DRIFT")
                if _stat_identity(os.fstat(child_fd)) != _stat_identity(path_after):
                    _blocked("DIRECTORY_DRIFT")
            finally:
                if snapshot_child_fd is not None:
                    os.close(snapshot_child_fd)
                os.close(child_fd)
            continue
        if stat.S_ISREG(observed.st_mode):
            if require_sealed_modes and stat.S_IMODE(observed.st_mode) not in {0o400, 0o500}:
                _blocked("SNAPSHOT_MODE")
            if state.file_count >= limits.max_files:
                _blocked("FILE_COUNT_LIMIT")
            state.file_count += 1
            size, sha256, mode = _read_regular_file(
                directory_fd,
                name,
                relative_path,
                observed,
                root_device,
                state,
                limits,
                test_hook,
                snapshot_directory_fd,
            )
            writer.write_record(
                {
                    "mode": mode,
                    "path": relative_path,
                    "sha256": sha256,
                    "size": size,
                    "type": "file",
                },
                relative_path,
                state,
                test_hook,
            )
            continue
        _blocked("NODE_SPECIAL")

    names_after = _bounded_sorted_directory_names(
        directory_fd,
        relative_directory,
        state,
        limits,
        test_hook,
        count_entries=False,
    )
    after = os.fstat(directory_fd)
    if names_before != names_after or _stat_identity(before) != _stat_identity(after):
        _blocked("DIRECTORY_DRIFT")


def _write_synthetic_layout_records(
    writer: _ManifestWriter,
    state: ResourceState,
    limits: ResourceLimits,
    layout_components: list[str],
    staging_profile: str,
) -> None:
    relative_path = ""
    for depth, component in enumerate(layout_components, start=1):
        if depth > limits.max_depth:
            _blocked("DEPTH_LIMIT")
        if state.entry_count >= limits.max_entries:
            _blocked("ENTRY_LIMIT")
        if state.directory_count >= limits.max_directories:
            _blocked("DIRECTORY_COUNT_LIMIT")
        relative_path = _relative_path(relative_path, component)
        _validate_staging_path(staging_profile, relative_path)
        state.entry_count += 1
        state.directory_count += 1
        writer.write_record(
            {"mode": 0o500, "path": relative_path, "type": "directory"},
            relative_path,
            state,
            None,
        )


def _build_snapshot_to_fd(
    artifact_root: str | os.PathLike[str],
    output_fd: int,
    *,
    limits: ResourceLimits,
    snapshot_layout: str = "root",
    staging_profile: str = "generic-artifact",
    synthesize_layout: bool = False,
    test_hook: TestHook | None = None,
    snapshot_root_fd: int | None = None,
    require_sealed_modes: bool = False,
) -> Snapshot:
    """Stream one stable artifact tree into a canonical manifest file."""
    artifact_path, root_fd, opened_root = _open_absolute_directory_no_symlinks(
        artifact_root,
        invalid_reason="ARTIFACT_ROOT_INVALID",
        drift_reason="ARTIFACT_ROOT_DRIFT",
    )
    try:
        if require_sealed_modes and stat.S_IMODE(opened_root.st_mode) != 0o500:
            _blocked("SNAPSHOT_MODE")
        state = ResourceState()
        writer = _ManifestWriter(
            output_fd,
            limits,
            snapshot_layout,
            staging_profile,
        )
        writer.start()
        layout_components = _snapshot_layout_components(snapshot_layout)
        if synthesize_layout:
            _write_synthetic_layout_records(
                writer,
                state,
                limits,
                layout_components,
                staging_profile,
            )
        relative_root = snapshot_layout if synthesize_layout and layout_components else ""
        starting_depth = len(layout_components) if synthesize_layout else 0
        _scan_directory(
            root_fd,
            relative_root,
            starting_depth,
            writer,
            state,
            limits,
            opened_root.st_dev,
            test_hook,
            staging_profile,
            snapshot_root_fd,
            require_sealed_modes,
        )
        _, checked_fd, checked_root = _open_absolute_directory_no_symlinks(
            artifact_path,
            invalid_reason="ARTIFACT_ROOT_INVALID",
            drift_reason="ARTIFACT_ROOT_DRIFT",
        )
        os.close(checked_fd)
        if _stat_identity(os.fstat(root_fd)) != _stat_identity(checked_root):
            _blocked("ARTIFACT_ROOT_DRIFT")
        writer.finish(state)
    finally:
        os.close(root_fd)

    return Snapshot(
        manifest_sha256=writer.digest.hexdigest(),
        manifest_bytes=writer.size,
        limits_sha256=limits.sha256(),
        entry_count=state.entry_count,
        file_count=state.file_count,
        directory_count=state.directory_count,
        total_bytes=state.total_bytes,
        manifest_record_count=state.manifest_record_count,
        snapshot_layout=snapshot_layout,
        staging_profile=staging_profile,
    )


def _is_within(candidate: str, parent: str) -> bool:
    try:
        return os.path.commonpath((candidate, parent)) == parent
    except ValueError:
        return False


def _validate_manifest_name(manifest_name: str) -> None:
    if not SAFE_OUTPUT_NAME.fullmatch(manifest_name) or manifest_name in {".", ".."}:
        _blocked("OUTPUT_NAME_UNSAFE")


def _open_evidence_root(
    repository_root: str | os.PathLike[str],
    artifact_root: str | os.PathLike[str],
    evidence_root: str | os.PathLike[str],
    *,
    sealed_snapshot_name: str | None = None,
    sealed_snapshot_layout: str = "root",
) -> int:
    repository_path, repository_fd, _ = _open_absolute_directory_no_symlinks(
        repository_root,
        invalid_reason="REPOSITORY_ROOT_INVALID",
        drift_reason="REPOSITORY_ROOT_DRIFT",
    )
    os.close(repository_fd)
    artifact_path, artifact_fd, artifact_observed = _open_absolute_directory_no_symlinks(
        artifact_root,
        invalid_reason="ARTIFACT_ROOT_INVALID",
        drift_reason="ARTIFACT_ROOT_DRIFT",
    )
    os.close(artifact_fd)
    evidence_path, evidence_fd, observed = _open_absolute_directory_no_symlinks(
        evidence_root,
        invalid_reason="EVIDENCE_ROOT_INVALID",
        drift_reason="EVIDENCE_ROOT_DRIFT",
    )
    if _is_within(evidence_path, repository_path):
        os.close(evidence_fd)
        _blocked("EVIDENCE_INSIDE_REPOSITORY")
    if sealed_snapshot_name is None:
        if _is_within(evidence_path, artifact_path):
            os.close(evidence_fd)
            _blocked("EVIDENCE_INSIDE_ARTIFACT")
        if _is_within(repository_path, evidence_path) or _is_within(artifact_path, evidence_path):
            os.close(evidence_fd)
            _blocked("EVIDENCE_CONTAINS_SOURCE")
    else:
        _validate_manifest_name(sealed_snapshot_name)
        layout_components = _snapshot_layout_components(sealed_snapshot_layout)
        del layout_components
        expected_snapshot_path = os.path.join(evidence_path, sealed_snapshot_name)
        if artifact_path != expected_snapshot_path:
            os.close(evidence_fd)
            _blocked("SNAPSHOT_SOURCE_REQUIRED")
        if stat.S_IMODE(artifact_observed.st_mode) != 0o500:
            os.close(evidence_fd)
            _blocked("SNAPSHOT_MODE")
        try:
            snapshot_root = os.lstat(sealed_snapshot_name, dir_fd=evidence_fd)
        except OSError:
            os.close(evidence_fd)
            _blocked("SNAPSHOT_UNAVAILABLE")
        if (
            not stat.S_ISDIR(snapshot_root.st_mode)
            or stat.S_IMODE(snapshot_root.st_mode) != 0o500
        ):
            os.close(evidence_fd)
            _blocked("SNAPSHOT_MODE")
    if stat.S_IMODE(observed.st_mode) != 0o700:
        os.close(evidence_fd)
        _blocked("EVIDENCE_MODE")
    return evidence_fd


def create_manifest(
    *,
    artifact_root: str | os.PathLike[str],
    repository_root: str | os.PathLike[str],
    evidence_root: str | os.PathLike[str],
    manifest_name: str,
    snapshot_name: str | None = None,
    snapshot_layout: str = "root",
    staging_profile: str = "generic-artifact",
    limits: ResourceLimits,
    test_hook: TestHook | None = None,
) -> Snapshot:
    """Seal a private read-only snapshot and its mode-0600 manifest."""
    _validate_manifest_name(manifest_name)
    snapshot_name = snapshot_name or f"{manifest_name}.snapshot"
    _validate_manifest_name(snapshot_name)
    layout_components = _snapshot_layout_components(snapshot_layout)
    _validate_staging_profile(staging_profile, snapshot_layout)
    if snapshot_name == manifest_name:
        _blocked("OUTPUT_NAME_UNSAFE")
    evidence_fd = _open_evidence_root(repository_root, artifact_root, evidence_root)
    output_fd: int | None = None
    snapshot_fd: int | None = None
    layout_fds: list[int] = []
    check_fd: int | None = None
    temporary_name = f".namoo-deploy-manifest.{os.getpid()}.{secrets.token_hex(16)}.tmp"
    check_names: list[str] = []
    temporary_created = False
    snapshot_created = False
    try:
        try:
            os.lstat(manifest_name, dir_fd=evidence_fd)
        except FileNotFoundError:
            pass
        except OSError:
            _blocked("OUTPUT_CREATE_FAILED")
        else:
            _blocked("OUTPUT_EXISTS")
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW
        if hasattr(os, "O_CLOEXEC"):
            flags |= os.O_CLOEXEC
        try:
            output_fd = os.open(temporary_name, flags, 0o600, dir_fd=evidence_fd)
        except OSError as error:
            if error.errno in {errno.EEXIST, errno.ELOOP}:
                _blocked("OUTPUT_EXISTS")
            _blocked("OUTPUT_CREATE_FAILED")
        temporary_created = True
        os.fchmod(output_fd, 0o600)
        output_metadata = os.fstat(output_fd)
        if (
            not stat.S_ISREG(output_metadata.st_mode)
            or stat.S_IMODE(output_metadata.st_mode) != 0o600
        ):
            _blocked("OUTPUT_MODE")

        try:
            os.mkdir(snapshot_name, 0o700, dir_fd=evidence_fd)
            snapshot_created = True
            snapshot_fd = os.open(
                snapshot_name,
                _open_flags(directory=True),
                dir_fd=evidence_fd,
            )
            snapshot_copy_fd = snapshot_fd
            for component in layout_components:
                os.mkdir(component, 0o700, dir_fd=snapshot_copy_fd)
                layout_fd = os.open(
                    component,
                    _open_flags(directory=True),
                    dir_fd=snapshot_copy_fd,
                )
                layout_fds.append(layout_fd)
                snapshot_copy_fd = layout_fd
        except OSError as error:
            if error.errno in {errno.EEXIST, errno.ELOOP}:
                _blocked("SNAPSHOT_EXISTS")
            _blocked("SNAPSHOT_CREATE_FAILED")

        snapshot = _build_snapshot_to_fd(
            artifact_root,
            output_fd,
            limits=limits,
            snapshot_layout=snapshot_layout,
            staging_profile=staging_profile,
            synthesize_layout=True,
            test_hook=test_hook,
            snapshot_root_fd=snapshot_copy_fd,
        )
        for layout_fd in reversed(layout_fds):
            os.fsync(layout_fd)
            os.fchmod(layout_fd, 0o500)
        os.fsync(snapshot_fd)
        os.fchmod(snapshot_fd, 0o500)
        for layout_fd in reversed(layout_fds):
            os.close(layout_fd)
        layout_fds.clear()
        os.close(snapshot_fd)
        snapshot_fd = None

        snapshot_path = os.path.join(
            os.fspath(evidence_root),
            snapshot_name,
        )
        for label, checked_root, mismatch_reason, synthesize_layout in (
            ("source", artifact_root, "SOURCE_DRIFT", True),
            ("snapshot", snapshot_path, "SNAPSHOT_DRIFT", False),
        ):
            check_name = (
                f".namoo-deploy-{label}-check.{os.getpid()}."
                f"{secrets.token_hex(16)}.tmp"
            )
            check_names.append(check_name)
            try:
                check_fd = os.open(check_name, flags, 0o600, dir_fd=evidence_fd)
            except OSError:
                _blocked("OUTPUT_CREATE_FAILED")
            os.fchmod(check_fd, 0o600)
            checked = _build_snapshot_to_fd(
                checked_root,
                check_fd,
                limits=limits,
                snapshot_layout=snapshot_layout,
                staging_profile=staging_profile,
                synthesize_layout=synthesize_layout,
                require_sealed_modes=label == "snapshot",
            )
            os.close(check_fd)
            check_fd = None
            os.unlink(check_name, dir_fd=evidence_fd)
            check_names.remove(check_name)
            if not hmac.compare_digest(snapshot.manifest_sha256, checked.manifest_sha256):
                _blocked(mismatch_reason)

        os.fsync(output_fd)
        os.close(output_fd)
        output_fd = None
        try:
            os.link(
                temporary_name,
                manifest_name,
                src_dir_fd=evidence_fd,
                dst_dir_fd=evidence_fd,
                follow_symlinks=False,
            )
        except OSError as error:
            if error.errno in {errno.EEXIST, errno.ELOOP}:
                _blocked("OUTPUT_EXISTS")
            _blocked("OUTPUT_PUBLISH_FAILED")
        os.unlink(temporary_name, dir_fd=evidence_fd)
        temporary_created = False
        os.fsync(evidence_fd)
        return Snapshot(
            manifest_sha256=snapshot.manifest_sha256,
            manifest_bytes=snapshot.manifest_bytes,
            limits_sha256=snapshot.limits_sha256,
            entry_count=snapshot.entry_count,
            file_count=snapshot.file_count,
            directory_count=snapshot.directory_count,
            total_bytes=snapshot.total_bytes,
            manifest_record_count=snapshot.manifest_record_count,
            snapshot_name=snapshot_name,
            snapshot_layout=snapshot_layout,
            staging_profile=staging_profile,
        )
    except BaseException:
        if check_fd is not None:
            os.close(check_fd)
            check_fd = None
        for check_name in check_names:
            try:
                os.unlink(check_name, dir_fd=evidence_fd)
            except OSError:
                pass
        if snapshot_fd is not None:
            os.close(snapshot_fd)
            snapshot_fd = None
        for layout_fd in reversed(layout_fds):
            os.close(layout_fd)
        layout_fds.clear()
        if snapshot_created:
            try:
                os.rmdir(snapshot_name, dir_fd=evidence_fd)
            except OSError:
                pass
        if output_fd is not None:
            os.close(output_fd)
            output_fd = None
        if temporary_created:
            try:
                os.unlink(temporary_name, dir_fd=evidence_fd)
            except OSError:
                pass
        raise
    finally:
        if check_fd is not None:
            os.close(check_fd)
        if snapshot_fd is not None:
            os.close(snapshot_fd)
        for layout_fd in reversed(layout_fds):
            os.close(layout_fd)
        if output_fd is not None:
            os.close(output_fd)
        os.close(evidence_fd)


def _verify_frozen_manifest(
    evidence_fd: int,
    manifest_name: str,
    limits: ResourceLimits,
    expected_manifest_sha256: str,
    expected_limits_sha256: str,
    snapshot_layout: str,
    staging_profile: str,
) -> None:
    if not re.fullmatch(r"[0-9a-f]{64}", expected_manifest_sha256):
        _blocked("MANIFEST_IDENTITY_INVALID")
    if not re.fullmatch(r"[0-9a-f]{64}", expected_limits_sha256):
        _blocked("LIMITS_IDENTITY_INVALID")
    if not hmac.compare_digest(limits.sha256(), expected_limits_sha256):
        _blocked("LIMITS_IDENTITY_MISMATCH")
    try:
        manifest_fd = os.open(manifest_name, _open_flags(), dir_fd=evidence_fd)
    except OSError:
        _blocked("MANIFEST_UNAVAILABLE")
    try:
        before = os.fstat(manifest_fd)
        if not stat.S_ISREG(before.st_mode) or stat.S_IMODE(before.st_mode) != 0o600:
            _blocked("MANIFEST_MODE")
        if before.st_size > limits.max_manifest_bytes:
            _blocked("MANIFEST_BYTES_LIMIT")
        expected_header = _manifest_header(
            limits,
            snapshot_layout,
            staging_profile,
        )
        observed_header = bytearray()
        digest = hashlib.sha256()
        remaining = before.st_size
        while remaining:
            chunk = os.read(manifest_fd, min(READ_CHUNK_BYTES, remaining))
            if not chunk:
                _blocked("MANIFEST_DRIFT")
            digest.update(chunk)
            if len(observed_header) < len(expected_header):
                needed = len(expected_header) - len(observed_header)
                observed_header.extend(chunk[:needed])
            remaining -= len(chunk)
        if os.read(manifest_fd, 1):
            _blocked("MANIFEST_DRIFT")
        after = os.fstat(manifest_fd)
        try:
            path_after = os.lstat(manifest_name, dir_fd=evidence_fd)
        except OSError:
            _blocked("MANIFEST_DRIFT")
        if (
            _stat_identity(before) != _stat_identity(after)
            or _stat_identity(before) != _stat_identity(path_after)
        ):
            _blocked("MANIFEST_DRIFT")
        if not hmac.compare_digest(bytes(observed_header), expected_header):
            _blocked("LIMITS_IDENTITY_MISMATCH")
        if not hmac.compare_digest(digest.hexdigest(), expected_manifest_sha256):
            _blocked("MANIFEST_IDENTITY_MISMATCH")
    finally:
        os.close(manifest_fd)


def verify_manifest(
    *,
    artifact_root: str | os.PathLike[str],
    repository_root: str | os.PathLike[str],
    evidence_root: str | os.PathLike[str],
    manifest_name: str,
    snapshot_name: str,
    snapshot_layout: str = "root",
    staging_profile: str = "generic-artifact",
    expected_manifest_sha256: str,
    expected_limits_sha256: str,
    limits: ResourceLimits,
    test_hook: TestHook | None = None,
) -> Verification:
    """Re-read only the sealed snapshot and compare its frozen manifest."""
    _validate_manifest_name(manifest_name)
    _validate_manifest_name(snapshot_name)
    _snapshot_layout_components(snapshot_layout)
    _validate_staging_profile(staging_profile, snapshot_layout)
    evidence_fd = _open_evidence_root(
        repository_root,
        artifact_root,
        evidence_root,
        sealed_snapshot_name=snapshot_name,
        sealed_snapshot_layout=snapshot_layout,
    )
    temporary_name = ""
    temporary_fd: int | None = None
    temporary_created = False
    snapshots: list[Snapshot] = []
    try:
        _verify_frozen_manifest(
            evidence_fd,
            manifest_name,
            limits,
            expected_manifest_sha256,
            expected_limits_sha256,
            snapshot_layout,
            staging_profile,
        )
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW
        if hasattr(os, "O_CLOEXEC"):
            flags |= os.O_CLOEXEC
        for pass_index in range(2):
            temporary_name = (
                f".namoo-deploy-verify-{pass_index}.{os.getpid()}."
                f"{secrets.token_hex(16)}.tmp"
            )
            try:
                temporary_fd = os.open(temporary_name, flags, 0o600, dir_fd=evidence_fd)
            except OSError:
                _blocked("OUTPUT_CREATE_FAILED")
            temporary_created = True
            os.fchmod(temporary_fd, 0o600)
            snapshot = _build_snapshot_to_fd(
                artifact_root,
                temporary_fd,
                limits=limits,
                snapshot_layout=snapshot_layout,
                staging_profile=staging_profile,
                test_hook=test_hook if pass_index == 0 else None,
                require_sealed_modes=True,
            )
            snapshots.append(snapshot)
            os.close(temporary_fd)
            temporary_fd = None
            os.unlink(temporary_name, dir_fd=evidence_fd)
            temporary_created = False
            if not hmac.compare_digest(
                expected_manifest_sha256,
                snapshot.manifest_sha256,
            ):
                break
    finally:
        if temporary_fd is not None:
            os.close(temporary_fd)
        if temporary_created:
            try:
                os.unlink(temporary_name, dir_fd=evidence_fd)
            except OSError:
                pass
        os.close(evidence_fd)
    snapshot = snapshots[-1]
    matches = all(
        hmac.compare_digest(expected_manifest_sha256, observed.manifest_sha256)
        for observed in snapshots
    )
    return Verification(
        matches=matches,
        status="VERIFIED" if matches else "MISMATCH",
        snapshot=snapshot,
    )


def _summary(
    status: str,
    snapshot: Snapshot,
    *,
    attempt_count: int,
    matches: bool | None = None,
) -> None:
    print(f"artifact_manifest_status={status}")
    print(f"attempt_count={attempt_count}")
    if matches is not None:
        print(f"artifact_match={'yes' if matches else 'no'}")
    print(f"entry_count={snapshot.entry_count}")
    print(f"file_count={snapshot.file_count}")
    print(f"directory_count={snapshot.directory_count}")
    print(f"total_bytes={snapshot.total_bytes}")
    print(f"manifest_record_count={snapshot.manifest_record_count}")
    print(f"manifest_bytes={snapshot.manifest_bytes}")
    print(f"limits_sha256={snapshot.limits_sha256}")
    print(f"manifest_sha256={snapshot.manifest_sha256}")


class _SafeArgumentParser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        del message
        _blocked("ARGUMENT_INVALID")


def _parser() -> argparse.ArgumentParser:
    parser = _SafeArgumentParser(add_help=True)
    subparsers = parser.add_subparsers(dest="operation", required=True)
    for operation in ("create", "verify"):
        command = subparsers.add_parser(operation)
        command.add_argument("--artifact-root", required=True)
        command.add_argument("--repository-root", required=True)
        command.add_argument("--evidence-root", required=True)
        command.add_argument("--manifest-name", required=True)
        command.add_argument("--snapshot-name", required=True)
        command.add_argument("--snapshot-layout", required=True)
        command.add_argument(
            "--staging-profile",
            choices=tuple(sorted(STAGING_PROFILES)),
            required=True,
        )
        for limit_name in HARD_LIMITS:
            command.add_argument("--" + limit_name.replace("_", "-"), required=True, type=int)
        if operation == "verify":
            command.add_argument("--expected-manifest-sha256", required=True)
            command.add_argument("--expected-limits-sha256", required=True)
            command.add_argument("--phase", choices=("pre", "post"), required=True)
    return parser


def _limits_from_arguments(arguments: argparse.Namespace) -> ResourceLimits:
    return ResourceLimits(**{name: getattr(arguments, name) for name in HARD_LIMITS})


def main(argv: list[str] | None = None) -> int:
    arguments: argparse.Namespace | None = None
    try:
        arguments = _parser().parse_args(argv)
        limits = _limits_from_arguments(arguments)
        if arguments.operation == "create":
            snapshot = create_manifest(
                artifact_root=arguments.artifact_root,
                repository_root=arguments.repository_root,
                evidence_root=arguments.evidence_root,
                manifest_name=arguments.manifest_name,
                snapshot_name=arguments.snapshot_name,
                snapshot_layout=arguments.snapshot_layout,
                staging_profile=arguments.staging_profile,
                limits=limits,
            )
            _summary("CREATED", snapshot, attempt_count=0)
            return 0
        verification = verify_manifest(
            artifact_root=arguments.artifact_root,
            repository_root=arguments.repository_root,
            evidence_root=arguments.evidence_root,
            manifest_name=arguments.manifest_name,
            snapshot_name=arguments.snapshot_name,
            snapshot_layout=arguments.snapshot_layout,
            staging_profile=arguments.staging_profile,
            expected_manifest_sha256=arguments.expected_manifest_sha256,
            expected_limits_sha256=arguments.expected_limits_sha256,
            limits=limits,
        )
        if verification.matches:
            _summary(
                "ARTIFACT_VERIFIED",
                verification.snapshot,
                attempt_count=0 if arguments.phase == "pre" else 1,
                matches=True,
            )
            return 0
        status = "BLOCKED" if arguments.phase == "pre" else "REMOTE_MUTATED_UNVERIFIED"
        _summary(
            status,
            verification.snapshot,
            attempt_count=0 if arguments.phase == "pre" else 1,
            matches=False,
        )
        return 78 if arguments.phase == "pre" else 80
    except ArtifactBlocked as error:
        post_attempt = (
            arguments is not None
            and arguments.operation == "verify"
            and arguments.phase == "post"
        )
        print(
            "artifact_manifest_status="
            + ("REMOTE_MUTATED_UNVERIFIED" if post_attempt else "BLOCKED")
        )
        print(f"attempt_count={1 if post_attempt else 0}")
        print(f"reason_code={error.reason_code}")
        return 80 if post_attempt else 78
    except BaseException:
        post_attempt = (
            arguments is not None
            and arguments.operation == "verify"
            and arguments.phase == "post"
        )
        print(
            "artifact_manifest_status="
            + ("REMOTE_MUTATED_UNVERIFIED" if post_attempt else "BLOCKED")
        )
        print(f"attempt_count={1 if post_attempt else 0}")
        print("reason_code=INTERNAL_ERROR")
        return 80 if post_attempt else 70


if __name__ == "__main__":
    sys.exit(main())
