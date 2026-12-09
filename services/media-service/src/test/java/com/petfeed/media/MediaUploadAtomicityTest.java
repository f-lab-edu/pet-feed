package com.petfeed.media;

import com.petfeed.media.repository.*;
import com.petfeed.media.service.MediaService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest
class MediaUploadAtomicityTest {
    @TempDir static Path storage;
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("media.storage-path", storage::toString);
    }
    @Autowired MediaService media;
    @Autowired MediaRepository files;
    @MockitoSpyBean MediaOutboxRepository outbox;

    @Test void failedOutboxInsertRollsBackMetadataAndRemovesUploadedFile() throws Exception {
        byte[] video = ByteBuffer.allocate(34).putInt(16).put("ftypisom".getBytes(StandardCharsets.US_ASCII))
                .putInt(0).putInt(9).put("moov".getBytes(StandardCharsets.US_ASCII)).put((byte) 0)
                .putInt(9).put("mdat".getBytes(StandardCharsets.US_ASCII)).put((byte) 0).array();
        doThrow(new IllegalStateException("Outbox unavailable")).when(outbox).save(any());
        assertThatThrownBy(() -> media.upload("owner", "video/mp4", video)).isInstanceOf(IllegalStateException.class);
        assertThat(files.count()).isZero();
        assertThat(outbox.count()).isZero();
        try (var entries = Files.list(storage)) { assertThat(entries.count()).isZero(); }
    }
}
