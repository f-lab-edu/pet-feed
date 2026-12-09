package com.petfeed.media;

import com.petfeed.media.domain.MediaFile;
import com.petfeed.media.repository.*;
import com.petfeed.media.service.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import java.io.IOException;
import java.nio.file.*;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest
class VideoProcessingTest {
    @TempDir static Path storage;
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("media.storage-path", storage::toString);
    }
    @MockitoBean VideoTranscoder transcoder;
    @Autowired VideoWorker worker;
    @Autowired VideoProcessingStore processing;
    @Autowired MediaUploadStore uploads;
    @Autowired MediaRepository files;
    @Autowired MediaOutboxRepository outbox;

    String upload() throws Exception {
        String id = UUID.randomUUID().toString();
        Files.write(storage.resolve(id), new byte[]{1});
        uploads.save(new MediaFile(id, "owner", "video/mp4", 1));
        return id;
    }

    @Test void duplicateDeliveryDoesNotTranscodeAgain() throws Exception {
        when(transcoder.leaseSeconds()).thenReturn(60L);
        doAnswer(call -> {
            Files.write(call.getArgument(1, Path.class), new byte[]{1, 2, 3});
            Files.write(call.getArgument(2, Path.class), new byte[]{4});
            return null;
        }).when(transcoder).transcode(any(), any(), any());
        String id = upload();
        worker.process(id);
        worker.process(id);
        var file = files.findById(id).orElseThrow();
        assertThat(file.getStatus()).isEqualTo("READY");
        assertThat(file.getProcessedSize()).isEqualTo(3L);
        assertThat(file.getAttempts()).isEqualTo(1);
        verify(transcoder, times(1)).transcode(any(), any(), any());
    }

    @Test void repeatedConversionFailureBecomesTerminalAndCleansPartialOutput() throws Exception {
        when(transcoder.leaseSeconds()).thenReturn(60L);
        doAnswer(call -> {
            Files.write(call.getArgument(1, Path.class), new byte[]{1});
            throw new IOException("Bad codec");
        }).when(transcoder).transcode(any(), any(), any());
        String id = upload();
        assertThatThrownBy(() -> worker.process(id)).isInstanceOf(IOException.class);
        assertThat(files.findById(id).orElseThrow().getStatus()).isEqualTo("PENDING");
        assertThatThrownBy(() -> worker.process(id)).isInstanceOf(IOException.class);
        worker.process(id);
        worker.process(id);
        assertThat(files.findById(id).orElseThrow().getStatus()).isEqualTo("FAILED");
        assertThat(Files.exists(storage.resolve(id + "-3.mp4"))).isFalse();
        verify(transcoder, times(3)).transcode(any(), any(), any());
    }

    @Test void expiredLeaseRecoversAndStaleWorkerCannotOverwriteNewResult() throws Exception {
        String id = upload();
        int expired = processing.claim(id, -1);
        int active = processing.claim(id, 60);
        assertThat(active).isEqualTo(expired + 1);
        assertThatThrownBy(() -> processing.claim(id, 60)).isInstanceOf(IllegalStateException.class);
        processing.ready(id, expired, "stale", 1);
        assertThat(files.findById(id).orElseThrow().getStatus()).isEqualTo("PROCESSING");
        processing.ready(id, active, id + "-2", 2);
        assertThat(files.findById(id).orElseThrow().getArtifact()).isEqualTo(id + "-2");
    }
}
