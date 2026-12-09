package com.petfeed.media.domain;

import jakarta.persistence.*;
import lombok.*;
import java.time.Instant;

@Entity
@Table(name = "media_files")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class MediaFile {
    @Id
    private String id;
    @Column(nullable = false, updatable = false)
    private String ownerKey;
    @Column(nullable = false, updatable = false)
    private String contentType;
    @Column(nullable = false, updatable = false)
    private long size;
    @Column(nullable = false, updatable = false)
    private Instant createdAt;
    @Column(nullable = false)
    private String status = "READY";
    private String error;
    @Column(nullable = false)
    private int attempts;
    private Instant leaseUntil;
    private String artifact;
    private Long processedSize;

    public MediaFile(String id, String ownerKey, String contentType, long size) {
        this.id = id;
        this.ownerKey = ownerKey;
        this.contentType = contentType;
        this.size = size;
        this.createdAt = Instant.now();
        if ("video/mp4".equals(contentType)) this.status = "PENDING";
    }

    public boolean terminal() { return status.equals("READY") || status.equals("FAILED"); }
    public void start(Instant leaseUntil) {
        this.status = "PROCESSING";
        this.attempts++;
        this.leaseUntil = leaseUntil;
    }
    public void ready(String artifact, long size) {
        this.status = "READY";
        this.artifact = artifact;
        this.processedSize = size;
        this.error = null;
        this.leaseUntil = null;
    }
    public void failed() {
        this.status = "FAILED";
        this.error = "VIDEO_PROCESSING_FAILED";
        this.leaseUntil = null;
    }
    public void retry() { this.status = "PENDING"; this.leaseUntil = null; }
}
