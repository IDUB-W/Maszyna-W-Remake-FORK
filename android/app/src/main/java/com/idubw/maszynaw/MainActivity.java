package com.idubw.maszynaw;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private ShakeHandler shakeHandler;
    private PinchZoomHandler pinchZoomHandler;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SpeechPlugin.class);
        registerPlugin(SpeechRecognitionPlugin.class);
        registerPlugin(LocalLlmPlugin.class);
        registerPlugin(FileSaverPlugin.class);
        registerPlugin(AssistantServicePlugin.class);
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    100
            );
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        AssistantForegroundService.setAppInForeground(this, true);

        new OrientationHandler(this).attach();

        if (this.bridge != null && this.bridge.getWebView() != null) {
            if (pinchZoomHandler == null) {
                pinchZoomHandler = new PinchZoomHandler(
                        this, this.bridge.getWebView()
                );
                pinchZoomHandler.attach();
            }

            if (shakeHandler == null) {
                shakeHandler = new ShakeHandler(
                        this, this.bridge.getWebView()
                );
            }
        }
    }

    @Override
    public void onStop() {
        AssistantForegroundService.setAppInForeground(this, false);
        super.onStop();
    }

    @Override
    public void onResume() {
        super.onResume();

        if (shakeHandler != null) {
            shakeHandler.start();
        }
    }

    @Override
    public void onPause() {
        if (shakeHandler != null) {
            shakeHandler.stop();
        }

        super.onPause();
    }
    
}