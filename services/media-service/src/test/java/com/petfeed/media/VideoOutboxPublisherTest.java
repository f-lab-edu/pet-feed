package com.petfeed.media;

import com.fasterxml.jackson.databind.json.JsonMapper;
import com.petfeed.media.domain.MediaOutbox;
import com.petfeed.media.repository.MediaOutboxRepository;
import com.petfeed.media.service.VideoOutboxPublisher;
import org.junit.jupiter.api.Test;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import static org.mockito.Mockito.*;

class VideoOutboxPublisherTest {
    @Test void brokerFailureKeepsEventUntilAcknowledgedRetry() {
        var outbox = mock(MediaOutboxRepository.class);
        @SuppressWarnings("unchecked") KafkaTemplate<String, String> kafka = mock(KafkaTemplate.class);
        var event = new MediaOutbox("video-id");
        when(outbox.findTop20ByOrderByCreatedAtAsc()).thenReturn(List.of(event));
        when(kafka.send(eq("videos"), eq("video-id"), anyString()))
                .thenReturn(CompletableFuture.failedFuture(new IllegalStateException("Broker unavailable")))
                .thenReturn(CompletableFuture.completedFuture(mock(SendResult.class)));
        var publisher = new VideoOutboxPublisher(outbox, kafka, JsonMapper.builder().findAndAddModules().build(), "videos");
        publisher.publish();
        verify(outbox, never()).deleteById(anyString());
        publisher.publish();
        verify(outbox).deleteById(event.getId());
    }
}
