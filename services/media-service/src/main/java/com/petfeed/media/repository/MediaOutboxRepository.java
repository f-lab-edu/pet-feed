package com.petfeed.media.repository;

import com.petfeed.media.domain.MediaOutbox;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface MediaOutboxRepository extends JpaRepository<MediaOutbox, String> {
    List<MediaOutbox> findTop20ByOrderByCreatedAtAsc();
}
