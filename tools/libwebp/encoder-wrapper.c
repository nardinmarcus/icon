/*
 * Repo-owned deterministic WebP encoder wrapper over libwebp 1.6.0.
 *
 * Contract (issue #119, IMPLEMENTATION-ENVELOPE):
 * - canonical RGBA8 sRGB unpremultiplied input only; no decode/demux/mux path exists here.
 * - frozen lossless WebPConfig; every field set explicitly, no library defaults relied upon.
 * - exactly one retained result; cleared on every path; single-threaded worker usage only.
 * - exports only the seven functions listed in scripts/build-libwebp-encoder.mjs.
 */
#include <stddef.h>
#include <stdint.h>

#include "src/webp/encode.h"

static WebPMemoryWriter icon_result_writer;
static int icon_result_present = 0;

int icon_webp_encoder_version(void) {
  return WebPGetEncoderVersion();
}

void icon_webp_result_clear(void) {
  if (icon_result_present) {
    WebPMemoryWriterClear(&icon_result_writer);
    icon_result_present = 0;
  }
  icon_result_writer.mem = NULL;
  icon_result_writer.size = 0;
  icon_result_writer.max_size = 0;
}

int icon_webp_encode(const uint8_t* rgba, int width, int height) {
  icon_webp_result_clear();
  if (rgba == NULL || width < 1 || height < 1 || width > 4096 || height > 4096) {
    return 0;
  }

  WebPConfig config;
  if (!WebPConfigInit(&config)) {
    return 0;
  }
  config.lossless = 1;
  config.quality = 100.0f;
  config.method = 6;
  config.image_hint = WEBP_HINT_GRAPH;
  config.target_size = 0;
  config.target_PSNR = 0.0f;
  config.segments = 4;
  config.sns_strength = 50;
  config.filter_strength = 60;
  config.filter_sharpness = 0;
  config.filter_type = 1;
  config.autofilter = 0;
  config.alpha_compression = 1;
  config.alpha_filtering = 1;
  config.alpha_quality = 100;
  config.pass = 1;
  config.show_compressed = 0;
  config.preprocessing = 0;
  config.partitions = 0;
  config.partition_limit = 0;
  config.emulate_jpeg_size = 0;
  config.thread_level = 0;
  config.low_memory = 0;
  config.near_lossless = 100;
  config.exact = 1;
  config.use_delta_palette = 0;
  config.use_sharp_yuv = 0;
  config.qmin = 0;
  config.qmax = 100;
  if (!WebPValidateConfig(&config)) {
    return 0;
  }
  if (WebPGetEncoderVersion() != 0x010600) {
    return 0;
  }

  WebPPicture picture;
  if (!WebPPictureInit(&picture)) {
    return 0;
  }
  WebPMemoryWriterInit(&icon_result_writer);
  picture.use_argb = 1;
  picture.width = width;
  picture.height = height;
  picture.writer = WebPMemoryWrite;
  picture.custom_ptr = &icon_result_writer;

  const int ok =
      WebPPictureImportRGBA(&picture, rgba, 4 * width) && WebPEncode(&config, &picture);
  WebPPictureFree(&picture);
  if (!ok) {
    WebPMemoryWriterClear(&icon_result_writer);
    return 0;
  }
  icon_result_present = 1;
  return 1;
}

const uint8_t* icon_webp_result_ptr(void) {
  return icon_result_present ? icon_result_writer.mem : NULL;
}

size_t icon_webp_result_size(void) {
  return icon_result_present ? (size_t)icon_result_writer.size : 0;
}
