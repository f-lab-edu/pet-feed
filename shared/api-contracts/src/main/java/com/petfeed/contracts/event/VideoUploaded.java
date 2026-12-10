package com.petfeed.contracts.event;

import java.time.Instant;

/** Versioned notification; file paths are resolved by the media owner, never trusted from messages. */
public record VideoUploaded(String eventId, String mediaId, Instant occurredAt, int schemaVersion) {}
