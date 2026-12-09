package com.petfeed.media;

import com.petfeed.media.domain.MediaFile;
import com.petfeed.media.repository.*;
import com.petfeed.media.service.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.kafka.test.context.EmbeddedKafka;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import java.nio.file.*;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(properties = {"media.video.kafka-enabled=true", "media.video.publish-delay-ms=100"})
@EmbeddedKafka(count = 3, partitions = 3, topics = {"media.video-uploaded.v1", "media.video-uploaded.v1.DLT"}, bootstrapServersProperty = "spring.kafka.bootstrap-servers",
        brokerProperties = {"default.replication.factor=3", "min.insync.replicas=2"})
@DirtiesContext
class VideoKafkaIntegrationTest {
    @TempDir static Path storage;
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("media.storage-path", storage::toString);
    }
    @MockitoBean VideoTranscoder transcoder;
    @Autowired MediaUploadStore uploads;
    @Autowired MediaRepository files;
    @Autowired MediaOutboxRepository outbox;
    @Autowired org.springframework.kafka.test.EmbeddedKafkaBroker broker;
    @Autowired org.springframework.kafka.core.KafkaTemplate<String, String> kafka;

    @Test void videoTopicsHaveThreeReplicasAndRequireTwoInSync() throws Exception {
        try (var admin = org.apache.kafka.clients.admin.Admin.create(java.util.Map.of(
                "bootstrap.servers", broker.getBrokersAsString()))) {
            var names = java.util.List.of("media.video-uploaded.v1", "media.video-uploaded.v1.DLT");
            var topics = admin.describeTopics(names).allTopicNames().get();
            for (var topic : topics.values()) {
                assertThat(topic.partitions()).hasSize(3);
                assertThat(topic.partitions()).allSatisfy(partition -> assertThat(partition.replicas()).hasSize(3));
            }
            var resources = names.stream().map(name -> new org.apache.kafka.common.config.ConfigResource(
                    org.apache.kafka.common.config.ConfigResource.Type.TOPIC, name)).toList();
            for (var config : admin.describeConfigs(resources).all().get().values())
                assertThat(config.get("min.insync.replicas").value()).isEqualTo("2");
        }
    }

    @Test void malformedEventIsQuarantinedInDeadLetterTopic() {
        var properties = org.springframework.kafka.test.utils.KafkaTestUtils.consumerProps(UUID.randomUUID().toString(), "false", broker);
        properties.put("auto.offset.reset", "earliest");
        try (var consumer = new org.springframework.kafka.core.DefaultKafkaConsumerFactory<>(properties,
                new org.apache.kafka.common.serialization.StringDeserializer(),
                new org.apache.kafka.common.serialization.StringDeserializer()).createConsumer()) {
            broker.consumeFromAnEmbeddedTopic(consumer, "media.video-uploaded.v1.DLT");
            kafka.send("media.video-uploaded.v1", "bad", "not-json");
            var record = org.springframework.kafka.test.utils.KafkaTestUtils.getSingleRecord(consumer, "media.video-uploaded.v1.DLT");
            assertThat(record.value()).isEqualTo("not-json");
        }
    }

    @Test void committedOutboxTravelsThroughKafkaAndCompletesVideo() throws Exception {
        when(transcoder.leaseSeconds()).thenReturn(60L);
        doAnswer(call -> {
            Files.write(call.getArgument(1, Path.class), new byte[]{1, 2});
            Files.write(call.getArgument(2, Path.class), new byte[]{3});
            return null;
        }).when(transcoder).transcode(any(), any(), any());
        String id = UUID.randomUUID().toString();
        Files.write(storage.resolve(id), new byte[]{0});
        uploads.save(new MediaFile(id, "owner", "video/mp4", 1));
        long deadline = System.nanoTime() + java.time.Duration.ofSeconds(45).toNanos();
        while (System.nanoTime() < deadline) {
            if (files.findById(id).orElseThrow().getStatus().equals("READY") && outbox.count() == 0) break;
            Thread.sleep(100);
        }
        assertThat(files.findById(id).orElseThrow().getStatus()).isEqualTo("READY");
        assertThat(outbox.count()).isZero();
        verify(transcoder, times(1)).transcode(any(), any(), any());
    }
}
