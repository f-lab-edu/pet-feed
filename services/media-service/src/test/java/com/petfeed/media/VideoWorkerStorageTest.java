package com.petfeed.media;

import com.petfeed.media.service.*;
import com.petfeed.infrastructure.storage.ObjectStorage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.io.IOException;
import java.nio.file.*;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class VideoWorkerStorageTest {
    @TempDir Path work;

    @Test void workerUsesStoragePortAndCleansWorkspaceAfterPartialUploadFailure() throws Exception {
        var storage = mock(ObjectStorage.class);
        var state = mock(VideoProcessingStore.class);
        var transcoder = mock(VideoTranscoder.class);
        String id = UUID.randomUUID().toString();
        when(state.claim(eq(id), anyLong())).thenReturn(1);
        doAnswer(call -> {
            Files.write(call.getArgument(1, Path.class), new byte[]{1});
            return null;
        }).when(storage).download(eq(id), any(Path.class));
        doAnswer(call -> {
            assertThat(Files.readAllBytes(call.getArgument(0, Path.class))).containsExactly((byte) 1);
            Files.write(call.getArgument(1, Path.class), new byte[]{2});
            Files.write(call.getArgument(2, Path.class), new byte[]{3});
            return null;
        }).when(transcoder).transcode(any(), any(), any());
        doThrow(new IOException("Storage write failed")).when(storage)
                .put(eq(id + "-1.jpg"), any(Path.class), eq("image/jpeg"));

        var worker = new VideoWorker(state, transcoder, storage, work.toString());
        assertThatThrownBy(() -> worker.process(id)).isInstanceOf(IOException.class);
        verify(storage).put(eq(id + "-1.mp4"), any(Path.class), eq("video/mp4"));
        verify(storage).delete(id + "-1.mp4");
        verify(storage).delete(id + "-1.jpg");
        verify(state, never()).ready(anyString(), anyInt(), anyString(), anyLong());
        try (var entries = Files.list(work)) { assertThat(entries.count()).isZero(); }
    }
}
