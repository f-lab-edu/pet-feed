package com.petfeed.media.config;

import com.petfeed.infrastructure.storage.ObjectStorage;
import com.petfeed.infrastructure.storage.local.LocalObjectStorage;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import java.io.IOException;

/** The application chooses the adapter; shared infrastructure has no media-specific settings. */
@Configuration(proxyBeanMethods = false)
public class StorageConfiguration {
    @Bean
    ObjectStorage objectStorage(@Value("${media.storage-path:./media-storage}") String directory) throws IOException {
        return new LocalObjectStorage(directory);
    }
}
