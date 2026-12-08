package com.shenzhenhome.toolbox;

import org.junit.Test;
import org.junit.Rule;
import org.junit.rules.TemporaryFolder;
import static org.junit.Assert.*;
import java.io.File;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;
import java.util.zip.ZipFile;

public class BackupArchiveTest {
    @Rule public TemporaryFolder directory = new TemporaryFolder();

    @Test public void streams160PhotosAndThumbnailsWithoutChangingContent() throws Exception {
        byte[] photo = new byte[128 * 1024];
        new Random(42).nextBytes(photo);
        File original = directory.newFile("原图.jpg");
        Files.write(original.toPath(), photo);
        List<BackupArchive.Source> files = new ArrayList<>();
        for (int i = 0; i < 160; i++) {
            files.add(new BackupArchive.Source(original, "images/p" + i + ".original"));
            files.add(new BackupArchive.Source(original, "images/p" + i + ".thumb.jpg"));
        }
        File target = directory.newFile("backup.zip");
        int[] completed = {0};
        BackupArchive.build(target, "{\"version\":1}", "{\"records\":[{\"community\":\"测试小区\"}]}", files,
            (done, total) -> { assertEquals(320, total); assertTrue(done >= completed[0]); completed[0] = done; });
        assertEquals(320, completed[0]);
        assertTrue(target.length() > 40L * 1024 * 1024);
        try (ZipFile zip = new ZipFile(target)) {
            assertEquals(322, zip.size());
            assertEquals("{\"version\":1}", new String(zip.getInputStream(zip.getEntry("manifest.json")).readAllBytes(), StandardCharsets.UTF_8));
            for (BackupArchive.Source source : files) {
                assertArrayEquals(photo, zip.getInputStream(zip.getEntry(source.entry)).readAllBytes());
            }
        }
    }

    @Test public void missingImageRejectsAndRemovesIncompleteArchive() throws Exception {
        File target = directory.newFile("partial.zip");
        List<BackupArchive.Source> files = Collections.singletonList(new BackupArchive.Source(new File(directory.getRoot(), "missing.jpg"), "images/missing.original"));
        try {
            BackupArchive.build(target, "{}", "{}", files, (done, total) -> {});
            fail("Should reject missing image");
        } catch (java.io.FileNotFoundException expected) { assertFalse(target.exists()); }
    }

    @Test public void emptyBackupStillContainsValidMetadata() throws Exception {
        File target = directory.newFile("empty.zip");
        BackupArchive.build(target, "{}", "{\"records\":[]}", Collections.emptyList(), (done, total) -> {});
        try (ZipFile zip = new ZipFile(target)) { assertEquals(2, zip.size()); }
    }
}
