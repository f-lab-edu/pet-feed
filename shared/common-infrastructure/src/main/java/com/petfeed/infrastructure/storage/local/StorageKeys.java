package com.petfeed.infrastructure.storage.local;

final class StorageKeys {
    private StorageKeys() {}
    public static String requireValid(String key) {
        if (key == null || !key.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}") || key.contains(".."))
            throw new IllegalArgumentException("Invalid storage key");
        return key;
    }
}
