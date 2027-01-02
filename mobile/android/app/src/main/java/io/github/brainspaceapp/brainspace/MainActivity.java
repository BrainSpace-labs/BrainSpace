package io.github.brainspaceapp.brainspace;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // the app's own plug-in is not in node_modules, so Capacitor does not find it by itself
        registerPlugin(BrainSpaceNativePlugin.class);
        if (savedInstanceState != null || isReopened()) forgetOpenedLink();
        super.onCreate(savedInstanceState);
    }

    private boolean isReopened() {
        return (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
    }

    private void forgetOpenedLink() {
        if (Intent.ACTION_VIEW.equals(getIntent().getAction())) setIntent(new Intent(Intent.ACTION_MAIN));
    }
}
