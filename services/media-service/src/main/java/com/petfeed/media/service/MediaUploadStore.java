package com.petfeed.media.service;

import com.petfeed.media.domain.*;
import com.petfeed.media.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class MediaUploadStore {
    private final MediaRepository files;
    private final MediaOutboxRepository outbox;

    @Transactional
    public MediaFile save(MediaFile file) {
        files.save(file);
        if (file.getStatus().equals("PENDING")) outbox.save(new MediaOutbox(file.getId()));
        return file;
    }
}
