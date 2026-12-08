package com.shenzhenhome.toolbox;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

/** Platform-independent streaming ZIP writer, also exercised by JVM tests. */
final class BackupArchive {
    static final class Source {
        final File file;
        final String entry;
        Source(File file, String entry) { this.file = file; this.entry = entry; }
    }

    interface Progress { void update(int completed, int total); }

    static void build(File target, String manifest, String data, List<Source> files, Progress progress) throws Exception {
        try {
            try (ZipOutputStream zip = new ZipOutputStream(new FileOutputStream(target))) {
                zip.setLevel(0);
                writeText(zip, "manifest.json", manifest);
                writeText(zip, "data/data.json", data);
                byte[] buffer = new byte[64 * 1024];
                for (int index = 0; index < files.size(); index++) {
                    Source source = files.get(index);
                    progress.update(index, files.size());
                    zip.putNextEntry(new ZipEntry(source.entry));
                    try (FileInputStream input = new FileInputStream(source.file)) {
                        int count;
                        while ((count = input.read(buffer)) != -1) zip.write(buffer, 0, count);
                    }
                    zip.closeEntry();
                    progress.update(index + 1, files.size());
                }
            }
            try (ZipFile zip = new ZipFile(target)) {
                if (zip.getEntry("manifest.json") == null || zip.getEntry("data/data.json") == null
                    || zip.size() != files.size() + 2) throw new IllegalStateException("备份文件校验失败");
            }
        } catch (Exception error) {
            target.delete();
            throw error;
        }
    }

    private static void writeText(ZipOutputStream zip, String path, String text) throws Exception {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > 8L * 1024 * 1024) throw new IllegalArgumentException("备份元数据过大");
        zip.putNextEntry(new ZipEntry(path));
        zip.write(bytes);
        zip.closeEntry();
    }
}
