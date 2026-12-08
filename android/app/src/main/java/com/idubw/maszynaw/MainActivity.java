package com.idubw.maszynaw;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onStart() {
        super.onStart();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            new PinchZoomHandler(this, this.bridge.getWebView()).attach();
        }
    }
}