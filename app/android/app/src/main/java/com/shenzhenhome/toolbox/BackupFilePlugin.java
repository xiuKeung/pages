package com.shenzhenhome.toolbox;

import android.app.Activity;
import android.content.Intent;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;
import java.io.InputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "BackupFile")
public class BackupFilePlugin extends Plugin {
    private static final int BUFFER_SIZE = 64 * 1024;
    private static final long MAX_METADATA_BYTES = 8L * 1024L * 1024L;

    @PluginMethod
    public void exportBackup(PluginCall call) {
        final JSArray files = call.getArray("files");
        final JSObject manifest = call.getObject("manifest");
        final JSObject data = call.getObject("data");
        if (manifest == null || data == null || files == null) {
            call.reject("缺少备份数据");
            return;
        }
        new Thread(() -> prepareExport(call, files, manifest, data), "anjia-backup-prepare").start();
    }

    private File exportSessionFile(String sessionId) {
        if (!validSession(sessionId)) throw new IllegalArgumentException("备份任务不存在");
        File directory = new File(getContext().getCacheDir(), "backup-exports");
        if (!directory.exists() && !directory.mkdirs()) throw new IllegalStateException("无法创建备份缓存目录");
        return new File(directory, sessionId + ".zip");
    }

    private void prepareExport(PluginCall call, JSArray files, JSObject manifest, JSObject data) {
        File archive = null;
        try {
            String sessionId = UUID.randomUUID().toString();
            archive = exportSessionFile(sessionId);
            List<BackupArchive.Source> sources = new ArrayList<>();
            // 在创建目标文件前生成完整 ZIP，系统选择器期间只保留短小的任务标识。
            for (int index = 0; index < files.length(); index++) {
                org.json.JSONObject item = files.getJSONObject(index);
                exportImageFile(item.getString("sourcePath"));
                String entry = item.getString("archivePath");
                if (!validImageArchivePath(entry, ".original") && !validImageArchivePath(entry, ".thumb.jpg")) {
                    throw new IllegalArgumentException("备份图片路径不合法");
                }
                sources.add(new BackupArchive.Source(exportImageFile(item.getString("sourcePath")), entry));
            }
            BackupArchive.build(archive, manifest.toString(), data.toString(), sources,
                (completed, total) -> sendExportProgress(call, completed, total));
            call.getData().remove("files");
            call.getData().remove("manifest");
            call.getData().remove("data");
            call.getData().put("exportSessionId", sessionId);
            sendExportPhase(call, "choose");
            getActivity().runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/zip");
                    intent.putExtra(Intent.EXTRA_TITLE, call.getString("filename", "安家笔记备份.zip"));
                    startActivityForResult(call, intent, "exportBackupResult");
                } catch (Exception error) {
                    exportSessionFile(sessionId).delete();
                    call.reject("无法打开保存窗口：" + error.getMessage(), error);
                }
            });
        } catch (Exception error) {
            if (archive != null) archive.delete();
            android.util.Log.e("AnjiaBackup", "prepare export failed", error);
            getActivity().runOnUiThread(() -> call.reject("无法准备备份：" + error.getMessage(), error));
        }
    }

    private File exportImageFile(String path) throws Exception {
        File directory = new File(getContext().getFilesDir(), "viewings").getCanonicalFile();
        File file = privateFile(path).getCanonicalFile();
        if (!file.getPath().startsWith(directory.getPath() + File.separator) || !file.isFile()) {
            throw new IllegalArgumentException("房源图片不存在或路径不合法：" + path);
        }
        return file;
    }

    @ActivityCallback
    private void exportBackupResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        final File archive;
        try { archive = exportSessionFile(call.getString("exportSessionId")); }
        catch (Exception error) { call.reject("备份任务已失效，请重新导出", error); return; }
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            archive.delete();
            call.reject("已取消选择保存位置");
            return;
        }
        Uri uri = result.getData().getData();
        new Thread(() -> {
            try {
                if (!archive.isFile() || archive.length() == 0) throw new IllegalStateException("备份缓存不存在，请重新导出");
                sendExportPhase(call, "copy");
                try (InputStream input = new FileInputStream(archive);
                     OutputStream output = getContext().getContentResolver().openOutputStream(uri, "w")) {
                    if (output == null) throw new IllegalStateException("无法写入所选位置");
                    byte[] buffer = new byte[BUFFER_SIZE];
                    long copied = 0;
                    int count;
                    long lastUpdate = 0;
                    while ((count = input.read(buffer)) != -1) {
                        output.write(buffer, 0, count);
                        copied += count;
                        long now = android.os.SystemClock.elapsedRealtime();
                        if (now - lastUpdate > 150) {
                            sendExportCopyProgress(call, copied, archive.length());
                            lastUpdate = now;
                        }
                    }
                    output.flush();
                    if (copied != archive.length()) throw new IllegalStateException("备份文件未写入完整");
                }
                JSObject response = new JSObject();
                response.put("uri", uri.toString());
                getActivity().runOnUiThread(() -> call.resolve(response));
            } catch (Exception error) {
                // ACTION_CREATE_DOCUMENT 创建的本次未完成文件不能作为有效备份保留。
                try { android.provider.DocumentsContract.deleteDocument(getContext().getContentResolver(), uri); }
                catch (Exception ignored) { }
                android.util.Log.e("AnjiaBackup", "copy export failed", error);
                getActivity().runOnUiThread(() -> call.reject("导出备份失败：" + error.getMessage(), error));
            } finally { archive.delete(); }
        }, "anjia-backup-export").start();
    }

    private void sendExportProgress(PluginCall call, int completed, int total) {
        JSObject event = new JSObject();
        event.put("jobId", call.getString("jobId"));
        event.put("completed", completed);
        event.put("total", total);
        event.put("percent", total == 0 ? 100 : completed * 100.0 / total);
        event.put("phase", "prepare");
        emitExportProgress(event);
    }

    private void sendExportPhase(PluginCall call, String phase) {
        JSObject event = new JSObject();
        event.put("jobId", call.getString("jobId"));
        event.put("phase", phase);
        emitExportProgress(event);
    }

    private void sendExportCopyProgress(PluginCall call, long copied, long total) {
        JSObject event = new JSObject();
        event.put("jobId", call.getString("jobId"));
        event.put("phase", "copy");
        event.put("percent", total == 0 ? 0 : copied * 100.0 / total);
        emitExportProgress(event);
    }

    private void emitExportProgress(JSObject event) {
        getActivity().runOnUiThread(() -> notifyListeners("backupExportProgress", event));
    }

    @PluginMethod
    public void save(PluginCall call) {
        String filename = call.getString("filename");
        String data = call.getString("data");
        if (filename == null || filename.isEmpty() || data == null || data.isEmpty()) {
            call.reject("缺少备份文件内容");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mimeType", "application/zip"));
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        startActivityForResult(call, intent, "saveResult");
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("已取消选择保存位置");
            return;
        }
        Uri uri = result.getData().getData();
        try (OutputStream output = getContext().getContentResolver().openOutputStream(uri, "w")) {
            if (output == null) throw new IllegalStateException("无法写入所选位置");
            output.write(Base64.decode(call.getString("data"), Base64.DEFAULT));
            output.flush();
            JSObject response = new JSObject();
            response.put("uri", uri.toString());
            call.resolve(response);
        } catch (Exception error) {
            call.reject("保存备份失败", error);
        }
    }

    @PluginMethod
    public void saveImages(PluginCall call) {
        JSArray images = call.getArray("images");
        if (images == null || images.length() == 0) {
            call.reject("没有可保存的图片");
            return;
        }
        try {
            for (int index = 0; index < images.length(); index++) {
                JSObject image = JSObject.fromJSONObject(images.getJSONObject(index));
                String filename = image.getString("filename");
                String data = image.getString("data");
                String mimeType = image.getString("mimeType", "image/jpeg");
                if (filename == null || filename.isEmpty() || data == null || data.isEmpty()) {
                    throw new IllegalArgumentException("图片内容不完整");
                }
                saveImage(filename, mimeType, data);
            }
            JSObject response = new JSObject();
            response.put("count", images.length());
            call.resolve(response);
        } catch (Exception error) {
            call.reject("保存图片失败", error);
        }
    }

    private void saveImage(String filename, String mimeType, String data) throws Exception {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            throw new IllegalStateException("当前 Android 版本不支持直接保存图片");
        }
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, filename);
        values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/安家笔记");
        values.put(MediaStore.Images.Media.IS_PENDING, 1);
        Uri uri = getContext().getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IllegalStateException("无法创建图片文件");
        try (OutputStream output = getContext().getContentResolver().openOutputStream(uri, "w")) {
            if (output == null) throw new IllegalStateException("无法写入图片文件");
            output.write(Base64.decode(data, Base64.DEFAULT));
            output.flush();
        } catch (Exception error) {
            getContext().getContentResolver().delete(uri, null, null);
            throw error;
        }
        values.clear();
        values.put(MediaStore.Images.Media.IS_PENDING, 0);
        getContext().getContentResolver().update(uri, values, null, null);
    }

    /**
     * Large backup archives must not cross the Capacitor bridge as Base64: a
     * 176 MB ZIP becomes more than 230 MB before JSZip starts unpacking it.
     * Keep the archive in the native cache and only return its small metadata.
     */
    @PluginMethod
    public void chooseBackup(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/zip");
        startActivityForResult(call, intent, "chooseBackupResult");
    }

    @ActivityCallback
    private void chooseBackupResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("已取消选择备份文件");
            return;
        }
        Uri uri = result.getData().getData();
        new Thread(() -> {
            String sessionId = UUID.randomUUID().toString();
            File archive = sessionFile(sessionId);
            try {
                long total = 0;
                try (android.database.Cursor cursor = getContext().getContentResolver().query(uri,
                    new String[]{android.provider.OpenableColumns.SIZE}, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) total = cursor.getLong(0);
                } catch (Exception ignored) { }
                try (InputStream input = getContext().getContentResolver().openInputStream(uri);
                     OutputStream output = new FileOutputStream(archive)) {
                    if (input == null) throw new IllegalStateException("无法读取所选备份文件");
                    byte[] buffer = new byte[BUFFER_SIZE];
                    int count;
                    long copied = 0, lastUpdate = 0;
                    while ((count = input.read(buffer)) != -1) {
                        output.write(buffer, 0, count);
                        copied += count;
                        long now = android.os.SystemClock.elapsedRealtime();
                        if (now - lastUpdate > 150) {
                            JSObject event = new JSObject();
                            event.put("jobId", call.getString("jobId"));
                            event.put("bytes", copied);
                            event.put("percent", total > 0 ? copied * 100.0 / total : 0);
                            getActivity().runOnUiThread(() -> notifyListeners("backupImportProgress", event));
                            lastUpdate = now;
                        }
                    }
                    output.flush();
                }
                try (ZipFile zip = new ZipFile(archive)) {
                    JSObject response = new JSObject();
                    response.put("sessionId", sessionId);
                    response.put("manifest", readText(zip, "manifest.json"));
                    response.put("data", readText(zip, "data/data.json"));
                    getActivity().runOnUiThread(() -> call.resolve(response));
                }
            } catch (Exception error) {
                archive.delete();
                android.util.Log.e("AnjiaBackup", "read import failed", error);
                getActivity().runOnUiThread(() -> call.reject("读取备份文件失败：" + error.getMessage(), error));
            }
        }, "anjia-backup-import-copy").start();
    }

    @PluginMethod
    public void extractBackupImage(PluginCall call) {
        String sessionId = call.getString("sessionId");
        String originalArchivePath = call.getString("originalArchivePath");
        String thumbnailArchivePath = call.getString("thumbnailArchivePath");
        String originalPath = call.getString("originalPath");
        String thumbnailPath = call.getString("thumbnailPath");
        if (!validSession(sessionId) || !validImageArchivePath(originalArchivePath, ".original")
                || !validImageArchivePath(thumbnailArchivePath, ".thumb.jpg")
                || !validPrivatePath(originalPath) || !validPrivatePath(thumbnailPath)) {
            call.reject("备份图片路径不合法");
            return;
        }
        File archive = sessionFile(sessionId);
        File original = privateFile(originalPath);
        File thumbnail = privateFile(thumbnailPath);
        new Thread(() -> {
            try (ZipFile zip = new ZipFile(archive)) {
                copyEntry(zip, originalArchivePath, original);
                copyEntry(zip, thumbnailArchivePath, thumbnail);
                getActivity().runOnUiThread(call::resolve);
            } catch (Exception error) {
                original.delete();
                thumbnail.delete();
                getActivity().runOnUiThread(() -> call.reject("保存备份图片失败：" + error.getMessage(), error));
            }
        }, "anjia-backup-import-image").start();
    }

    @PluginMethod
    public void discardBackup(PluginCall call) {
        String sessionId = call.getString("sessionId");
        if (validSession(sessionId)) sessionFile(sessionId).delete();
        call.resolve();
    }

    private File importDirectory() {
        File directory = new File(getContext().getCacheDir(), "backup-imports");
        if (!directory.exists() && !directory.mkdirs()) throw new IllegalStateException("无法创建备份缓存目录");
        return directory;
    }

    private File sessionFile(String sessionId) {
        return new File(importDirectory(), sessionId + ".zip");
    }

    private File privateFile(String path) {
        return new File(getContext().getFilesDir(), path);
    }

    private boolean validSession(String value) {
        return value != null && value.matches("[0-9a-fA-F-]{36}");
    }

    private boolean validImageArchivePath(String path, String suffix) {
        return path != null && path.startsWith("images/") && path.endsWith(suffix)
            && !path.contains("..") && !path.contains("\\") && !path.startsWith("/");
    }

    private boolean validPrivatePath(String path) {
        return path != null && path.startsWith("viewings/restored-") && !path.contains("..")
            && !path.contains("\\") && !path.startsWith("/");
    }

    private String readText(ZipFile zip, String path) throws Exception {
        ZipEntry entry = zip.getEntry(path);
        if (entry == null || entry.isDirectory() || entry.getSize() > MAX_METADATA_BYTES) {
            throw new IllegalArgumentException("备份缺少必要数据");
        }
        try (InputStream input = zip.getInputStream(entry)) {
            java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[BUFFER_SIZE];
            int count;
            while ((count = input.read(buffer)) != -1) {
                output.write(buffer, 0, count);
                if (output.size() > MAX_METADATA_BYTES) throw new IllegalArgumentException("备份元数据过大");
            }
            return output.toString(StandardCharsets.UTF_8.name());
        }
    }

    private void copyEntry(ZipFile zip, String archivePath, File target) throws Exception {
        ZipEntry entry = zip.getEntry(archivePath);
        if (entry == null || entry.isDirectory()) throw new IllegalArgumentException("备份图片文件缺失");
        File parent = target.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IllegalStateException("无法创建图片目录");
        try (InputStream input = zip.getInputStream(entry); OutputStream output = new FileOutputStream(target, false)) {
            transfer(input, output);
        }
    }

    private void copy(InputStream input, File target) throws Exception {
        File parent = target.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IllegalStateException("无法创建缓存目录");
        try (OutputStream output = new FileOutputStream(target, false)) {
            transfer(input, output);
        }
    }

    private void transfer(InputStream input, OutputStream output) throws Exception {
        byte[] buffer = new byte[BUFFER_SIZE];
        int count;
        while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        output.flush();
    }
}
