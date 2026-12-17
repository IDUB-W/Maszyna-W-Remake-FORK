package com.idubw.maszynaw;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {

    private ShakeHandler shakeHandler;
    private PinchZoomHandler pinchZoomHandler;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SpeechPlugin.class);
        registerPlugin(SpeechRecognitionPlugin.class);
        registerPlugin(LocalLlmPlugin.class);
        registerPlugin(FileSaverPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onStart() {
        super.onStart();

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