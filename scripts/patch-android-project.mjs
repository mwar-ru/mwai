#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

function findFile(dir, targetName) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findFile(full, targetName);
      if (hit) return hit;
    } else if (entry.name === targetName) {
      return full;
    }
  }
  return null;
}

function patchManifestAndFileProvider() {
  const manifestPath = 'src-tauri/gen/android/app/src/main/AndroidManifest.xml';
  if (!fs.existsSync(manifestPath)) {
    console.log('WARNING: AndroidManifest.xml not found!');
    return;
  }
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('android.permission.REQUEST_INSTALL_PACKAGES')) {
    manifest = manifest.replace(
      /<manifest([^>]*)>/,
      '<manifest$1>\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
    );
  }
  const hasFileProvider = manifest.includes('androidx.core.content.FileProvider');
  let xmlResName = 'file_paths';
  if (hasFileProvider) {
    const m = manifest.match(/android:resource="@xml\/([^"]+)"/);
    if (m && m[1]) xmlResName = m[1];
  } else {
    const providerBlock = [
      '        <provider',
      '            android:name="androidx.core.content.FileProvider"',
      '            android:authorities="${applicationId}.fileprovider"',
      '            android:exported="false"',
      '            android:grantUriPermissions="true">',
      '            <meta-data',
      '                android:name="android.support.FILE_PROVIDER_PATHS"',
      '                android:resource="@xml/file_paths" />',
      '        </provider>',
      '    </application>',
    ].join('\n');
    manifest = manifest.replace('</application>', providerBlock);
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');

  const xmlDir = 'src-tauri/gen/android/app/src/main/res/xml';
  fs.mkdirSync(xmlDir, { recursive: true });
  const xmlPath = path.join(xmlDir, `${xmlResName}.xml`);
  let xml = fs.existsSync(xmlPath)
    ? fs.readFileSync(xmlPath, 'utf8')
    : '<?xml version="1.0" encoding="utf-8"?>\n<paths xmlns:android="http://schemas.android.com/apk/res/android">\n</paths>\n';
  const entries = [
    { check: 'mwai-updates', tag: '    <cache-path name="mwai_updates" path="mwai-updates/" />' },
    { check: 'mwai_cache_root', tag: '    <cache-path name="mwai_cache_root" path="." />' },
    { check: 'mwai_files_root', tag: '    <files-path name="mwai_files_root" path="." />' },
    { check: 'mwai_ext_files', tag: '    <external-files-path name="mwai_ext_files" path="." />' },
  ];
  for (const e of entries) {
    if (!xml.includes(e.check)) {
      xml = xml.replace('</paths>', `${e.tag}\n</paths>`);
    }
  }
  fs.writeFileSync(xmlPath, xml, 'utf8');
  console.log('Patched AndroidManifest.xml and', xmlPath);
}

function patchMainActivity() {
  const mainActivityPath = findFile('src-tauri/gen/android/app/src/main/java', 'MainActivity.kt');
  if (!mainActivityPath) {
    console.log('WARNING: MainActivity.kt not found!');
    return;
  }
  const orig = fs.readFileSync(mainActivityPath, 'utf8');
  const pkgMatch = orig.match(/^package\s+[^\r\n]+/m);
  const pkgLine = pkgMatch ? pkgMatch[0] : 'package mwar.ru.mwai';

  const ktLines = [
    pkgLine,
    '',
    'import android.annotation.SuppressLint',
    'import android.app.Activity',
    'import android.content.Intent',
    'import android.graphics.Color',
    'import android.net.Uri',
    'import android.os.Build',
    'import android.os.Bundle',
    'import android.os.Environment',
    'import android.provider.DocumentsContract',
    'import android.provider.Settings',
    'import android.webkit.JavascriptInterface',
    'import android.webkit.WebView',
    'import androidx.activity.OnBackPressedCallback',
    'import androidx.activity.result.ActivityResultLauncher',
    'import androidx.activity.result.contract.ActivityResultContracts',
    'import androidx.core.content.FileProvider',
    'import androidx.core.view.ViewCompat',
    'import androidx.core.view.WindowCompat',
    'import androidx.core.view.WindowInsetsCompat',
    'import androidx.core.view.WindowInsetsControllerCompat',
    'import org.json.JSONObject',
    'import java.io.File',
    '',
    'class MwaiAndroidBridge(private val activity: MainActivity) {',
    '  @JavascriptInterface',
    '  fun installApk(filePath: String): String {',
    '    return try {',
    '      val file = File(filePath)',
    '      if (!file.exists()) {',
    '        return "error:APK file not found: $filePath"',
    '      }',
    '      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {',
    '        activity.runOnUiThread {',
    '          val settingsIntent = Intent(',
    '            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,',
    '            Uri.parse("package:${activity.packageName}")',
    '          ).apply {',
    '            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)',
    '          }',
    '          activity.startActivity(settingsIntent)',
    '        }',
    '        return "needs_permission"',
    '      }',
    '      val uri = FileProvider.getUriForFile(',
    '        activity,',
    '        "${activity.packageName}.fileprovider",',
    '        file',
    '      )',
    '      activity.runOnUiThread {',
    '        val intent = Intent(Intent.ACTION_VIEW).apply {',
    '          setDataAndType(uri, "application/vnd.android.package-archive")',
    '          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)',
    '          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)',
    '        }',
    '        activity.startActivity(intent)',
    '      }',
    '      "launched"',
    '    } catch (e: Exception) {',
    '      "error:${e.message ?: e.javaClass.simpleName}"',
    '    }',
    '  }',
    '',
    '  @JavascriptInterface',
    '  fun setSystemBarTheme(isDark: Boolean) {',
    '    activity.runOnUiThread {',
    '      activity.applySystemBarColors(isDark)',
    '    }',
    '  }',
    '',
    '  @JavascriptInterface',
    '  fun pickDirectory(callbackId: String, title: String?) {',
    '    activity.runOnUiThread {',
    '      activity.launchDirectoryPicker(callbackId)',
    '    }',
    '  }',
    '',
    '  @JavascriptInterface',
    '  fun pickFile(callbackId: String, title: String?) {',
    '    activity.runOnUiThread {',
    '      activity.launchFilePicker(callbackId)',
    '    }',
    '  }',
    '',
    '  @JavascriptInterface',
    '  fun pickSaveFile(callbackId: String, title: String?, defaultName: String?, mimeType: String?) {',
    '    activity.runOnUiThread {',
    '      activity.launchSaveFilePicker(callbackId, defaultName, mimeType)',
    '    }',
    '  }',
    '',
    '  @JavascriptInterface',
    '  fun readUriText(uriString: String): String {',
    '    return try {',
    '      val uri = Uri.parse(uriString)',
    '      val stream = activity.contentResolver.openInputStream(uri)',
    '        ?: return JSONObject().put("ok", false).put("error", "Не удалось открыть поток чтения.").toString()',
    '      val text = stream.bufferedReader(Charsets.UTF_8).use { it.readText() }',
    '      JSONObject().put("ok", true).put("text", text).toString()',
    '    } catch (e: Exception) {',
    '      JSONObject().put("ok", false).put("error", e.message ?: e.javaClass.simpleName).toString()',
    '    }',
    '  }',
    '',
    '  @JavascriptInterface',
    '  fun writeUriText(uriString: String, content: String): String {',
    '    return try {',
    '      val uri = Uri.parse(uriString)',
    '      val stream = activity.contentResolver.openOutputStream(uri, "wt")',
    '        ?: activity.contentResolver.openOutputStream(uri, "w")',
    '        ?: return JSONObject().put("ok", false).put("error", "Не удалось открыть поток записи.").toString()',
    '      stream.bufferedWriter(Charsets.UTF_8).use { it.write(content) }',
    '      JSONObject().put("ok", true).toString()',
    '    } catch (e: Exception) {',
    '      JSONObject().put("ok", false).put("error", e.message ?: e.javaClass.simpleName).toString()',
    '    }',
    '  }',
    '}',
    '',
    'class MainActivity : TauriActivity() {',
    '  private var mwaiWebView: WebView? = null',
    '  private var pendingPickerCallbackId: String? = null',
    '  private var pendingPickerMode: String? = null',
    '  private lateinit var pickerLauncher: ActivityResultLauncher<Intent>',
    '',
    '  private fun resolvePickerResult(callbackId: String, value: String?) {',
    '    val wv = mwaiWebView ?: return',
    '    val jsId = JSONObject.quote(callbackId)',
    '    val jsVal = if (value != null) JSONObject.quote(value) else "null"',
    '    runOnUiThread {',
    '      wv.evaluateJavascript("window.__mwaiAndroidPickerResolve && window.__mwaiAndroidPickerResolve($jsId, $jsVal);", null)',
    '    }',
    '  }',
    '',
    '  private fun rejectPickerResult(callbackId: String, message: String) {',
    '    val wv = mwaiWebView ?: return',
    '    val jsId = JSONObject.quote(callbackId)',
    '    val jsMsg = JSONObject.quote(message)',
    '    runOnUiThread {',
    '      wv.evaluateJavascript("window.__mwaiAndroidPickerReject && window.__mwaiAndroidPickerReject($jsId, $jsMsg);", null)',
    '    }',
    '  }',
    '',
    '  private fun tryMapTreeUriToFilesystemPath(uri: Uri): String? {',
    '    return try {',
    '      if (uri.authority != "com.android.externalstorage.documents") return null',
    '      val docId = DocumentsContract.getTreeDocumentId(uri) ?: return null',
    '      val parts = docId.split(":", limit = 2)',
    '      if (parts.isEmpty() || !parts[0].equals("primary", ignoreCase = true)) return null',
    '      val rel = if (parts.size > 1) parts[1] else ""',
    '      val base = Environment.getExternalStorageDirectory().absolutePath',
    '      val candidate = if (rel.isEmpty()) base else "$base/$rel"',
    '      val file = File(candidate)',
    '      if (file.exists() && file.canRead() && file.canWrite()) candidate else null',
    '    } catch (_: Exception) {',
    '      null',
    '    }',
    '  }',
    '',
    '  fun launchDirectoryPicker(callbackId: String) {',
    '    pendingPickerCallbackId?.let { resolvePickerResult(it, null) }',
    '    pendingPickerCallbackId = callbackId',
    '    pendingPickerMode = "tree"',
    '    try {',
    '      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {',
    '        addFlags(',
    '          Intent.FLAG_GRANT_READ_URI_PERMISSION or',
    '          Intent.FLAG_GRANT_WRITE_URI_PERMISSION or',
    '          Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or',
    '          Intent.FLAG_GRANT_PREFIX_URI_PERMISSION',
    '        )',
    '      }',
    '      pickerLauncher.launch(intent)',
    '    } catch (e: Exception) {',
    '      pendingPickerCallbackId = null',
    '      pendingPickerMode = null',
    '      rejectPickerResult(callbackId, e.message ?: "Не удалось открыть системный выбор папки")',
    '    }',
    '  }',
    '',
    '  fun launchFilePicker(callbackId: String) {',
    '    pendingPickerCallbackId?.let { resolvePickerResult(it, null) }',
    '    pendingPickerCallbackId = callbackId',
    '    pendingPickerMode = "file"',
    '    try {',
    '      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {',
    '        addCategory(Intent.CATEGORY_OPENABLE)',
    '        type = "*/*"',
    '        addFlags(',
    '          Intent.FLAG_GRANT_READ_URI_PERMISSION or',
    '          Intent.FLAG_GRANT_WRITE_URI_PERMISSION or',
    '          Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION',
    '        )',
    '      }',
    '      pickerLauncher.launch(intent)',
    '    } catch (e: Exception) {',
    '      pendingPickerCallbackId = null',
    '      pendingPickerMode = null',
    '      rejectPickerResult(callbackId, e.message ?: "Не удалось открыть системный выбор файла")',
    '    }',
    '  }',
    '',
    '  fun launchSaveFilePicker(callbackId: String, defaultName: String?, mimeType: String?) {',
    '    pendingPickerCallbackId?.let { resolvePickerResult(it, null) }',
    '    pendingPickerCallbackId = callbackId',
    '    pendingPickerMode = "save"',
    '    try {',
    '      val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {',
    '        addCategory(Intent.CATEGORY_OPENABLE)',
    '        type = if (!mimeType.isNullOrBlank()) mimeType else "application/octet-stream"',
    '        if (!defaultName.isNullOrBlank()) {',
    '          putExtra(Intent.EXTRA_TITLE, defaultName)',
    '        }',
    '        addFlags(',
    '          Intent.FLAG_GRANT_READ_URI_PERMISSION or',
    '          Intent.FLAG_GRANT_WRITE_URI_PERMISSION or',
    '          Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION',
    '        )',
    '      }',
    '      pickerLauncher.launch(intent)',
    '    } catch (e: Exception) {',
    '      pendingPickerCallbackId = null',
    '      pendingPickerMode = null',
    '      rejectPickerResult(callbackId, e.message ?: "Не удалось открыть системный диалог сохранения")',
    '    }',
    '  }',
    '',
    '  override fun onCreate(savedInstanceState: Bundle?) {',
    '    super.onCreate(savedInstanceState)',
    '    pickerLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->',
    '      val cbId = pendingPickerCallbackId ?: return@registerForActivityResult',
    '      val mode = pendingPickerMode',
    '      pendingPickerCallbackId = null',
    '      pendingPickerMode = null',
    '      if (result.resultCode != Activity.RESULT_OK) {',
    '        resolvePickerResult(cbId, null)',
    '        return@registerForActivityResult',
    '      }',
    '      val data = result.data',
    '      val uri = data?.data',
    '      if (uri == null) {',
    '        resolvePickerResult(cbId, null)',
    '        return@registerForActivityResult',
    '      }',
    '      try {',
    '        val takeFlags = (data.flags) and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)',
    '        if (takeFlags != 0) {',
    '          contentResolver.takePersistableUriPermission(uri, takeFlags)',
    '        }',
    '      } catch (_: Exception) {',
    '        // Some providers do not support persistable URI permissions',
    '      }',
    '      val mapped = if (mode == "tree") tryMapTreeUriToFilesystemPath(uri) else null',
    '      resolvePickerResult(cbId, mapped ?: uri.toString())',
    '    }',
    '    WindowCompat.setDecorFitsSystemWindows(window, true)',
    '    applySystemBarColors(true)',
    '    val contentView = findViewById<android.view.View>(android.R.id.content)',
    '    if (contentView != null) {',
    '      ViewCompat.setOnApplyWindowInsetsListener(contentView) { view, insets ->',
    '        val bars = insets.getInsets(',
    '          WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()',
    '        )',
    '        view.setPadding(bars.left, bars.top, bars.right, bars.bottom)',
    '        insets',
    '      }',
    '    }',
    '    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {',
    '      override fun handleOnBackPressed() {',
    '        val wv = mwaiWebView',
    '        if (wv == null) {',
    '          isEnabled = false',
    '          onBackPressedDispatcher.onBackPressed()',
    '          isEnabled = true',
    '          return',
    '        }',
    '        wv.evaluateJavascript("window.__mwaiHandleBack ? window.__mwaiHandleBack() : false") { result ->',
    '          if (result != "true") {',
    '            runOnUiThread {',
    '              isEnabled = false',
    '              onBackPressedDispatcher.onBackPressed()',
    '              isEnabled = true',
    '            }',
    '          }',
    '        }',
    '      }',
    '    })',
    '  }',
    '',
    '  @Suppress("DEPRECATION")',
    '  fun applySystemBarColors(isDark: Boolean) {',
    '    val bg = if (isDark) Color.parseColor("#020617") else Color.parseColor("#f8fafc")',
    '    window.statusBarColor = bg',
    '    window.navigationBarColor = bg',
    '    val controller = WindowInsetsControllerCompat(window, window.decorView)',
    '    controller.isAppearanceLightStatusBars = !isDark',
    '    controller.isAppearanceLightNavigationBars = !isDark',
    '    findViewById<android.view.View>(android.R.id.content)?.setBackgroundColor(bg)',
    '  }',
    '',
    '  @SuppressLint("SetJavaScriptEnabled")',
    '  override fun onWebViewCreate(webView: WebView) {',
    '    super.onWebViewCreate(webView)',
    '    mwaiWebView = webView',
    '    webView.settings.javaScriptEnabled = true',
    '    webView.addJavascriptInterface(MwaiAndroidBridge(this), "MwaiAndroid")',
    '  }',
    '}',
    '',
  ];

  fs.writeFileSync(mainActivityPath, ktLines.join('\n'), 'utf8');
  console.log('Patched MainActivity.kt:', mainActivityPath);
}

function patchAdaptiveIconBackground() {
  // Replace Tauri default opaque white Android adaptive icon background with dark navy matching the app icon
  const resDir = 'src-tauri/gen/android/app/src/main/res';
  const bgHex = '#080D1A';
  const bgColorFile = path.join(resDir, 'values', 'ic_launcher_background.xml');
  fs.mkdirSync(path.dirname(bgColorFile), { recursive: true });
  fs.writeFileSync(
    bgColorFile,
    [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<resources>',
      `    <color name="ic_launcher_background">${bgHex}</color>`,
      '</resources>',
      '',
    ].join('\n'),
    'utf8',
  );
  const colorsFile = path.join(resDir, 'values', 'colors.xml');
  if (fs.existsSync(colorsFile)) {
    let colorsXml = fs.readFileSync(colorsFile, 'utf8');
    if (colorsXml.includes('ic_launcher_background')) {
      colorsXml = colorsXml.replace(
        /<color\s+name="ic_launcher_background">[^<]*<\/color>/g,
        `<color name="ic_launcher_background">${bgHex}</color>`,
      );
      fs.writeFileSync(colorsFile, colorsXml, 'utf8');
    }
  }
  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  if (fs.existsSync(anydpiDir)) {
    for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
      const p = path.join(anydpiDir, name);
      if (!fs.existsSync(p)) continue;
      let xml = fs.readFileSync(p, 'utf8');
      xml = xml.replace(
        /<background\s+android:drawable="[^"]*"\s*\/>/g,
        '<background android:drawable="@color/ic_launcher_background" />',
      );
      fs.writeFileSync(p, xml, 'utf8');
      console.log('Patched adaptive icon background:', p);
    }
  }
  for (const sub of ['drawable', 'drawable-v24']) {
    const d = path.join(resDir, sub, 'ic_launcher_background.xml');
    if (fs.existsSync(d)) {
      let vxml = fs.readFileSync(d, 'utf8');
      vxml = vxml.replace(/android:fillColor="#(?:[fF]{3}|[fF]{6}|[fF]{8})"/g, `android:fillColor="${bgHex}"`);
      vxml = vxml.replace(/android:color="#(?:[fF]{3}|[fF]{6}|[fF]{8})"/g, `android:color="${bgHex}"`);
      fs.writeFileSync(d, vxml, 'utf8');
      console.log('Patched drawable icon background:', d);
    }
  }
  console.log('Set Android adaptive icon background to', bgHex);
}

patchManifestAndFileProvider();
patchMainActivity();
patchAdaptiveIconBackground();
