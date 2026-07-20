package dev.icon.toolchain;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.AdaptiveIconDrawable;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

public final class MainActivity extends Activity {
    public static final String LAUNCHER_MARKER = "ICON_ANDROID_LAUNCHER_READY";
    public static final String NORMAL_MARKER = "ICON_ANDROID_NORMAL_READY";
    public static final String ROUND_MARKER = "ICON_ANDROID_ROUND_READY";
    public static final String MONOCHROME_MARKER = "ICON_ANDROID_MONOCHROME_READY";
    private static final String ACTION_EXTRA = "icon_harness_action";
    private static final String LAYER_EXTRA = "icon_harness_layer";
    private static final String RENDER_ACTION = "render-layer";
    private static final int RENDER_SIZE = 108;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        showLauncherSurface();
        renderRequestedLayer(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        renderRequestedLayer(intent);
    }

    @android.annotation.TargetApi(33)
    private void showLauncherSurface() {
        LinearLayout surface = new LinearLayout(this);
        surface.setOrientation(LinearLayout.VERTICAL);
        surface.setGravity(Gravity.CENTER);
        surface.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        surface.setPadding(48, 48, 48, 48);

        Drawable normal = getDrawable(R.mipmap.ic_launcher).mutate();
        Drawable round = getDrawable(R.mipmap.ic_launcher_round).mutate();
        if (!(normal instanceof AdaptiveIconDrawable)) {
            throw new IllegalStateException("API 37.0 normal launcher resource must resolve as AdaptiveIconDrawable.");
        }
        Drawable monochrome = ((AdaptiveIconDrawable) normal).getMonochrome();
        if (monochrome == null) {
            throw new IllegalStateException("API 37.0 themed launcher resource has no monochrome drawable.");
        }
        monochrome = monochrome.mutate();
        int monochromeTint = Color.rgb(103, 80, 164);
        monochrome.setTint(monochromeTint);

        addResourceSurface(surface, normal, "Normal launcher resource", NORMAL_MARKER);
        addResourceSurface(surface, round, "Round launcher resource", ROUND_MARKER);
        addResourceSurface(surface, monochrome, "Themed monochrome resource", MONOCHROME_MARKER);

        TextView marker = new TextView(this);
        marker.setText(LAUNCHER_MARKER);
        marker.setContentDescription(LAUNCHER_MARKER);
        marker.setGravity(Gravity.CENTER);
        surface.addView(marker, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        setContentView(surface);

        String resourceMetadata = "{\n"
            + "  \"status\": \"presented\",\n"
            + "  \"normalMarker\": \"" + NORMAL_MARKER + "\",\n"
            + "  \"normalClass\": \"" + normal.getClass().getName() + "\",\n"
            + "  \"roundMarker\": \"" + ROUND_MARKER + "\",\n"
            + "  \"roundClass\": \"" + round.getClass().getName() + "\",\n"
            + "  \"monochromeMarker\": \"" + MONOCHROME_MARKER + "\",\n"
            + "  \"monochromeClass\": \"" + monochrome.getClass().getName() + "\",\n"
            + "  \"monochromeTint\": \"#FF6750A4\"\n"
            + "}\n";
        try {
            writeBytes("launcher-resources.json", resourceMetadata.getBytes(StandardCharsets.UTF_8));
        } catch (IOException error) {
            throw new IllegalStateException("Unable to persist Android launcher resource metadata.", error);
        }
    }

    private void addResourceSurface(LinearLayout surface, Drawable drawable, String label, String marker) {
        ImageView icon = new ImageView(this);
        icon.setImageDrawable(drawable);
        icon.setContentDescription(marker);
        surface.addView(icon, new LinearLayout.LayoutParams(168, 168));

        TextView caption = new TextView(this);
        caption.setText(label);
        caption.setContentDescription(marker);
        caption.setGravity(Gravity.CENTER);
        surface.addView(caption, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
    }

    private void renderRequestedLayer(Intent intent) {
        if (!RENDER_ACTION.equals(intent.getStringExtra(ACTION_EXTRA))) return;
        String layer = intent.getStringExtra(LAYER_EXTRA);
        if (!"background".equals(layer) && !"foreground".equals(layer) && !"monochrome".equals(layer)) {
            throw new IllegalArgumentException("Unsupported Android icon layer.");
        }

        String resourceName = "ic_launcher_" + layer;
        String resourceType = "drawable";
        int resourceId = getResources().getIdentifier(resourceName, resourceType, getPackageName());
        if (resourceId == 0) {
            resourceType = "mipmap";
            resourceId = getResources().getIdentifier(resourceName, resourceType, getPackageName());
        }
        if (resourceId == 0) throw new IllegalStateException("Packaged layer resource is unavailable: " + layer);

        Drawable drawable = getResources().getDrawableForDensity(
            resourceId,
            DisplayMetrics.DENSITY_DEFAULT,
            getTheme()
        ).mutate();
        Bitmap bitmap = Bitmap.createBitmap(RENDER_SIZE, RENDER_SIZE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        drawable.setBounds(0, 0, RENDER_SIZE, RENDER_SIZE);
        drawable.draw(canvas);

        int[] argb = new int[RENDER_SIZE * RENDER_SIZE];
        bitmap.getPixels(argb, 0, RENDER_SIZE, 0, 0, RENDER_SIZE, RENDER_SIZE);
        byte[] rgba = new byte[argb.length * 4];
        for (int index = 0; index < argb.length; index += 1) {
            int pixel = argb[index];
            int offset = index * 4;
            rgba[offset] = (byte) ((pixel >> 16) & 0xff);
            rgba[offset + 1] = (byte) ((pixel >> 8) & 0xff);
            rgba[offset + 2] = (byte) (pixel & 0xff);
            rgba[offset + 3] = (byte) ((pixel >>> 24) & 0xff);
        }

        try {
            writeBytes("render-" + layer + ".rgba", rgba);
            try (FileOutputStream png = openFileOutput("render-" + layer + ".png", MODE_PRIVATE)) {
                if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, png)) {
                    throw new IOException("Android Bitmap PNG compression failed.");
                }
            }
            String metadata = "{\n"
                + "  \"status\": \"rendered\",\n"
                + "  \"layer\": \"" + layer + "\",\n"
                + "  \"resourceType\": \"" + resourceType + "\",\n"
                + "  \"drawableClass\": \"" + drawable.getClass().getName() + "\",\n"
                + "  \"width\": " + RENDER_SIZE + ",\n"
                + "  \"height\": " + RENDER_SIZE + ",\n"
                + "  \"rgbaByteLength\": " + rgba.length + "\n"
                + "}\n";
            writeBytes("render-" + layer + ".json", metadata.getBytes(StandardCharsets.UTF_8));
        } catch (IOException error) {
            throw new IllegalStateException("Unable to persist Android framework raster evidence.", error);
        } finally {
            bitmap.recycle();
        }
    }

    private void writeBytes(String name, byte[] bytes) throws IOException {
        try (FileOutputStream output = openFileOutput(name, MODE_PRIVATE)) {
            output.write(bytes);
        }
    }
}
