package com.petfeed.contracts.dto.response;

public record MediaResponse(String mediaId, String contentType, long size, String status, String error) {
    public MediaResponse(String mediaId, String contentType, long size) {
        this(mediaId, contentType, size, "READY", null);
    }
}
