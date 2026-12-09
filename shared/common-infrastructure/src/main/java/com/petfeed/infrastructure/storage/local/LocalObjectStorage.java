package com.petfeed.infrastructure.storage.local;

import com.petfeed.infrastructure.storage.ObjectStorage;
import org.springframework.core.io.*;
import java.io.*;
import java.nio.file.*;

/** Works with a local disk or an OS-mounted NAS/physical volume. */
public class LocalObjectStorage implements ObjectStorage {
    private final Path root;
    public LocalObjectStorage(String directory) throws IOException {
        Path root = Path.of(directory);
        Files.createDirectories(root);
        this.root = root.toRealPath();
    }
    private Path path(String key) throws IOException {
        Path path = root.resolve(StorageKeys.requireValid(key));
        if (Files.isSymbolicLink(path)) throw new IOException("Storage keys cannot reference symbolic links");
        return path;
    }
    @Override public void put(String key, byte[] bytes, String contentType) throws IOException {
        Path target = path(key);
        Path staging = Files.createTempFile(root, ".upload-", ".tmp");
        try { Files.write(staging, bytes); publish(staging, target); }
        finally { Files.deleteIfExists(staging); }
    }
    @Override public void put(String key, Path source, String contentType) throws IOException {
        Path target = path(key);
        Path staging = Files.createTempFile(root, ".upload-", ".tmp");
        try { Files.copy(source, staging, StandardCopyOption.REPLACE_EXISTING); publish(staging, target); }
        finally { Files.deleteIfExists(staging); }
    }
    private void publish(Path staging, Path target) throws IOException {
        try { Files.move(staging, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING); }
        catch (AtomicMoveNotSupportedException unsupported) {
            Files.move(staging, target, StandardCopyOption.REPLACE_EXISTING);
        }
    }
    @Override public void download(String key, Path destination) throws IOException {
        Files.copy(requireFile(key), destination, StandardCopyOption.REPLACE_EXISTING);
    }
    @Override public Resource resource(String key) throws IOException { return new FileSystemResource(requireFile(key)); }
    private Path requireFile(String key) throws IOException {
        Path file = path(key);
        if (!Files.isRegularFile(file)) throw new FileNotFoundException(key);
        return file;
    }
    @Override public void delete(String key) throws IOException { Files.deleteIfExists(path(key)); }
}
