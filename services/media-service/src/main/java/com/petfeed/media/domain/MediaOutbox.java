package com.petfeed.media.domain;

import jakarta.persistence.*;
import lombok.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "media_outbox")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class MediaOutbox {
    @Id private String id;
    @Column(nullable = false) private String mediaId;
    @Column(nullable = false) private Instant createdAt;

    public MediaOutbox(String mediaId) {
        this.id = UUID.randomUUID().toString();
        this.mediaId = mediaId;
        this.createdAt = Instant.now();
    }
}
