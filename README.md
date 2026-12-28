### Either use the js with [Tampermonkey](https://www.tampermonkey.net/)
or
### use the xpi and import the extension to your *waterfox/firefox*
1. Open about:config in Waterfox's address bar.
2. Search for the preference xpinstall.signatures.required.
3. Toggle its value to false.
4. Try installing your .xpi file again via about:addons → gear icon → Install Add-on From File....

#### then
##### on mobile :
Go to Waterfox's Settings and look for an option named "Install extension from file" (it's now in the normal Settings menu, not hidden).
2. Select your .xpi file.

##### on pc  :
1. Open the Debugging Interface: In Waterfox's address bar, type about:debugging and press Enter.
2. Select This Firefox: Click on "This Firefox" in the left sidebar (Waterfox uses the same engine, so this option is still labeled "This Firefox").
3. Load the Extension: Click the "Load Temporary Add-on…" button.
4. Choose Your Manifest: In the file picker that opens, navigate to your extension's folder and select the manifest.json file.

# الباقي :
ws:v0.30

# الاختبارات :
1 buffer
2 fetch lang

١ lib feed
٢ lang fetch at lib
٣ all in all hierarchy (widget and lib)
 ٤ مدير المصادر at lib
٥ البحث

