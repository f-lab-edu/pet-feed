package com.petfeed.media.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.petfeed.contracts.event.VideoUploaded;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "media.video.kafka-enabled", havingValue = "true", matchIfMissing = true)
public class VideoUploadedListener {
    private final ObjectMapper json;
    private final VideoWorker worker;

    @KafkaListener(topics = "${media.video.topic:media.video-uploaded.v1}", groupId = "media-video-worker-v1")
    public void receive(String payload) throws Exception {
        var event = json.readValue(payload, VideoUploaded.class);
        if (event == null || event.schemaVersion() != 1 || event.eventId() == null || event.occurredAt() == null)
            throw new IllegalArgumentException("Invalid video event envelope");
        java.util.UUID.fromString(event.eventId());
        worker.process(event.mediaId());
    }
}
