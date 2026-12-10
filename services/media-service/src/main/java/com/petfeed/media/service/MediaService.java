package com.petfeed.media.service;

import com.petfeed.media.domain.MediaFile;
import com.petfeed.media.repository.MediaRepository;
import com.petfeed.contracts.dto.response.MediaResponse;
import com.petfeed.infrastructure.storage.ObjectStorage;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.io.IOException;
import java.io.FileNotFoundException;
import java.util.*;

@Service
public class MediaService {
    private final MediaRepository files;
    private final ObjectStorage storage;
    private final MediaUploadStore uploads;

    public MediaService(MediaRepository files, MediaUploadStore uploads, ObjectStorage storage) {
        this.files = files;
        this.uploads = uploads;
        this.storage = storage;
    }

    public MediaResponse upload(String owner, String contentType, byte[] body) throws IOException {
        if (owner == null || owner.isBlank()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String actualType = MediaValidator.validate(body, contentType);
        String id = UUID.randomUUID().toString();
        try {
            storage.put(id, body, actualType);
            // Repository commit finishes before returning; a failed commit removes the file.
            var saved = uploads.save(new MediaFile(id, owner, actualType, body.length));
            return describe(saved);
        } catch (IOException | RuntimeException failure) {
            try { storage.delete(id); } catch (IOException cleanup) { failure.addSuppressed(cleanup); }
            throw failure;
        }
    }

    public List<MediaResponse> validateOwnership(String owner, List<String> ids) {
        if (ids == null || ids.size() > 6 || new HashSet<>(ids).size() != ids.size())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return ids.stream().map(this::get).map(file -> {
            if (!file.getOwnerKey().equals(owner)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            requireReady(file);
            return describe(file);
        }).toList();
    }

    public MediaFile get(String id) {
        if (id == null || !id.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return files.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    public Resource resource(MediaFile file) throws IOException {
        requireReady(file);
        return storedResource(file.getArtifact() == null ? file.getId() : file.getArtifact() + ".mp4");
    }

    public MediaResponse status(String owner, String id) {
        var file = get(id);
        if (!file.getOwnerKey().equals(owner)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return describe(file);
    }

    public Resource thumbnail(MediaFile file) throws IOException {
        requireReady(file);
        if (file.getArtifact() == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return storedResource(file.getArtifact() + ".jpg");
    }

    private Resource storedResource(String key) throws IOException {
        try { return storage.resource(key); }
        catch (FileNotFoundException missing) { throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Media not found", missing); }
    }

    public long contentSize(MediaFile file) {
        return file.getProcessedSize() == null ? file.getSize() : file.getProcessedSize();
    }

    private void requireReady(MediaFile file) {
        if (!file.getStatus().equals("READY"))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Video is not ready");
    }

    private MediaResponse describe(MediaFile file) {
        return new MediaResponse(file.getId(), file.getContentType(), contentSize(file), file.getStatus(), file.getError());
    }
}
