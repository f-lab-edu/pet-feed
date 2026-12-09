package com.petfeed.infrastructure.storage;

import org.springframework.core.io.Resource;
import java.io.IOException;
import java.nio.file.Path;

/**
 * External object storage contract. Keys are application-generated names, not paths or URLs.
 * A successful put replaces the object at the key. Missing reads throw FileNotFoundException;
 * deleting a missing object succeeds. Callers close streams opened from returned resources.
 * Implementations must not expose partially written objects after a successful put.
 */
public interface ObjectStorage {
    void put(String key, byte[] bytes, String contentType) throws IOException;
    void put(String key, Path source, String contentType) throws IOException;
    void download(String key, Path destination) throws IOException;
    /** Repeatable resource: Spring MVC can open a fresh stream for each HTTP byte range. */
    Resource resource(String key) throws IOException;
    void delete(String key) throws IOException;
}
