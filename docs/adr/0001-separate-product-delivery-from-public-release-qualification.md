# Separate product delivery from public release qualification

Icon uses two independent delivery lanes: Product MVP capabilities ship and improve through the Web Technical Preview, while Public MVP Release Qualification remains a separate evidence gate for the Public MVP claim. This preserves the full native, browser, human, task, and device evidence contract without allowing an environment-specific qualification route to block user-visible product progress; product changes may invalidate a qualification candidate, but they do not pause the Product MVP lane.

## Consequences

- Web Technical Preview delivery must never imply that Public MVP qualification passed.
- Qualification work must start from the then-current clean product source and cannot reuse historical candidate evidence.
- Release-infrastructure prerequisites cannot be dependencies of Product MVP improvement Issues.
