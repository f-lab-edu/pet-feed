package com.petfeed.media.repository;

import com.petfeed.media.domain.MediaFile;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MediaRepository extends JpaRepository<MediaFile, String> {
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select m from MediaFile m where m.id = :id")
    java.util.Optional<MediaFile> lockById(@org.springframework.data.repository.query.Param("id") String id);
}
