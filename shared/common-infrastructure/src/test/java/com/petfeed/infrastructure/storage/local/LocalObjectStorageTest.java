package com.petfeed.infrastructure.storage.local;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.io.FileNotFoundException;
import java.nio.file.*;
import static org.assertj.core.api.Assertions.*;

class LocalObjectStorageTest {
    @TempDir Path directory;

    @Test void keysAreConfinedAndResourcesCanBeReopened() throws Exception {
        var storage = new LocalObjectStorage(directory.resolve("objects").toString());
        storage.put("video-1", new byte[]{1, 2, 3}, "video/mp4");
        var resource = storage.resource("video-1");
        for (int i = 0; i < 2; i++) {
            try (var input = resource.getInputStream()) { assertThat(input.readAllBytes()).containsExactly((byte) 1, (byte) 2, (byte) 3); }
        }
        Path download = directory.resolve("download");
        storage.download("video-1", download);
        assertThat(Files.readAllBytes(download)).containsExactly((byte) 1, (byte) 2, (byte) 3);
        assertThatThrownBy(() -> storage.put("../outside", new byte[]{1}, "video/mp4"))
                .isInstanceOf(IllegalArgumentException.class);
        storage.delete("video-1");
        storage.delete("video-1");
        assertThatThrownBy(() -> storage.resource("video-1")).isInstanceOf(FileNotFoundException.class);
    }
}
