package com.petfeed.media.service;

import org.apache.kafka.clients.admin.NewTopic;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.*;
import org.springframework.kafka.config.TopicBuilder;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.core.KafkaTemplate;
import org.apache.kafka.common.TopicPartition;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.util.backoff.FixedBackOff;

@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "media.video.kafka-enabled", havingValue = "true", matchIfMissing = true)
public class VideoKafkaConfiguration {
    @Value("${media.video.replication-factor:3}") private int replicas;
    @Value("${media.video.min-insync-replicas:2}") private int minIsr;

    private NewTopic topic(String name) {
        if (minIsr < 1 || minIsr > replicas) throw new IllegalArgumentException("Invalid Kafka replication settings");
        return TopicBuilder.name(name).partitions(3).replicas(replicas)
                .config("min.insync.replicas", Integer.toString(minIsr)).build();
    }
    @Bean
    NewTopic videoUploadedTopic(@Value("${media.video.topic:media.video-uploaded.v1}") String topic) {
        return topic(topic);
    }

    @Bean
    NewTopic videoDeadLetterTopic(@Value("${media.video.topic:media.video-uploaded.v1}") String topic) {
        return topic(topic + ".DLT");
    }

    @Bean
    DefaultErrorHandler videoErrorHandler(KafkaTemplate<String, String> kafka) {
        // Business failures become FAILED in the DB after three attempts. Infrastructure failures
        // and expired leases must keep retrying rather than silently discarding work.
        var recoverer = new DeadLetterPublishingRecoverer(kafka,
                (record, failure) -> new TopicPartition(record.topic() + ".DLT", record.partition()));
        recoverer.setFailIfSendResultIsError(true);
        var handler = new DefaultErrorHandler(recoverer, new FixedBackOff(5000, FixedBackOff.UNLIMITED_ATTEMPTS));
        handler.addNotRetryableExceptions(IllegalArgumentException.class, com.fasterxml.jackson.core.JsonProcessingException.class);
        return handler;
    }
}
