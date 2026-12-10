package com.petfeed.media.service;

import lombok.extern.slf4j.Slf4j;
import com.petfeed.infrastructure.storage.ObjectStorage;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import java.nio.file.*;
import java.util.UUID;

@Slf4j
@Service
public class VideoWorker {
    private final VideoProcessingStore store;
    private final VideoTranscoder transcoder;
    private final ObjectStorage storage;
    private final Path workRoot;

    public VideoWorker(VideoProcessingStore store, VideoTranscoder transcoder, ObjectStorage storage,
            @Value("${media.video.work-path:./media-work}") String workPath) throws java.io.IOException {
        this.store = store;
        this.transcoder = transcoder;
        this.storage = storage;
        this.workRoot = Path.of(workPath).toAbsolutePath().normalize();
        Files.createDirectories(workRoot);
    }

    public void process(String id) throws Exception {
        if (id == null || !UUID.fromString(id).toString().equals(id)) throw new IllegalArgumentException("Invalid media ID");
        int attempt = store.claim(id, transcoder.leaseSeconds());
        if (attempt == 0) return;
        String artifact = id + "-" + attempt;
        Path work = Files.createTempDirectory(workRoot, id + "-");
        Path source = work.resolve("source");
        Path video = work.resolve("video.mp4");
        Path thumbnail = work.resolve("thumbnail.jpg");
        try {
            try {
                storage.download(id, source);
                transcoder.transcode(source, video, thumbnail);
                storage.put(artifact + ".mp4", video, "video/mp4");
                storage.put(artifact + ".jpg", thumbnail, "image/jpeg");
            } catch (Exception failure) {
                for (String key : new String[]{artifact + ".mp4", artifact + ".jpg"}) {
                    try { storage.delete(key); } catch (Exception cleanup) { failure.addSuppressed(cleanup); }
                }
                log.warn("Video processing failed: mediaId={}, attempt={}", id, attempt, failure);
                if (failure instanceof InterruptedException) {
                    Thread.currentThread().interrupt();
                    throw failure;
                }
                if (!store.failedAttempt(id, attempt)) throw failure;
                return;
            }
            // Do not delete durable objects after an ambiguous DB commit failure.
            store.ready(id, attempt, artifact, Files.size(video));
        } finally {
            // Only files in this worker-created directory are temporary.
            for (Path path : new Path[]{source, video, thumbnail, work}) {
                try { Files.deleteIfExists(path); }
                catch (Exception cleanup) { log.warn("Could not clean video workspace: {}", path, cleanup); }
            }
        }
    }
}
