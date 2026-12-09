package com.petfeed.media.service;

import com.petfeed.media.repository.MediaRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;

@Service
@RequiredArgsConstructor
public class VideoProcessingStore {
    private final MediaRepository files;

    @Transactional
    public int claim(String id, long leaseSeconds) {
        var file = files.lockById(id).orElseThrow(() -> new IllegalStateException("Missing media: " + id));
        if (file.terminal()) return 0;
        if (file.getLeaseUntil() != null && file.getLeaseUntil().isAfter(Instant.now()))
            throw new IllegalStateException("Video processing lease is active");
        if (file.getAttempts() >= 3) { file.failed(); return 0; }
        file.start(Instant.now().plusSeconds(leaseSeconds));
        return file.getAttempts();
    }

    @Transactional
    public void ready(String id, int attempt, String artifact, long size) {
        var file = files.lockById(id).orElseThrow();
        if (file.getStatus().equals("PROCESSING") && file.getAttempts() == attempt)
            file.ready(artifact, size);
    }

    @Transactional
    public boolean failedAttempt(String id, int attempt) {
        var file = files.lockById(id).orElseThrow();
        if (file.terminal()) return true;
        if (file.getAttempts() != attempt) return false;
        if (attempt >= 3) { file.failed(); return true; }
        file.retry();
        return false;
    }
}
