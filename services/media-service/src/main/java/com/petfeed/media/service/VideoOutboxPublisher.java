package com.petfeed.media.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.petfeed.contracts.event.VideoUploaded;
import com.petfeed.media.repository.MediaOutboxRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import java.util.concurrent.TimeUnit;

@Slf4j
@Component
@ConditionalOnProperty(name = "media.video.kafka-enabled", havingValue = "true", matchIfMissing = true)
public class VideoOutboxPublisher {

    private final MediaOutboxRepository outbox;
    private final KafkaTemplate<String, String> kafka;
    private final ObjectMapper json;
    private final String topic;

    public VideoOutboxPublisher(MediaOutboxRepository outbox, KafkaTemplate<String, String> kafka,
            ObjectMapper json, @Value("${media.video.topic:media.video-uploaded.v1}") String topic) {
        this.outbox = outbox;
        this.kafka = kafka;
        this.json = json;
        this.topic = topic;
    }

    @Scheduled(fixedDelayString = "${media.video.publish-delay-ms:2000}")
    public void publish() {
        for (var event : outbox.findTop20ByOrderByCreatedAtAsc()) {
            try {
                String payload = json.writeValueAsString(new VideoUploaded(event.getId(), event.getMediaId(), event.getCreatedAt(), 1));
                kafka.send(topic, event.getMediaId(), payload).get(15, TimeUnit.SECONDS);
                outbox.deleteById(event.getId());
            } catch (Exception failure) {
                log.warn("Video event remains in outbox: eventId={}", event.getId(), failure);
                if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
                return;
            }
        }
    }
}
