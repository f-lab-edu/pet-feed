package com.petfeed.media.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;

@Component
public class VideoTranscoder {
    private final String executable;
    private final long timeout;

    public VideoTranscoder(@Value("${media.video.ffmpeg:ffmpeg}") String executable,
            @Value("${media.video.timeout-seconds:120}") long timeout) {
        if (timeout < 1 || timeout > 600) throw new IllegalArgumentException("Video timeout must be 1..600 seconds");
        this.executable = executable;
        this.timeout = timeout;
    }

    public long leaseSeconds() { return timeout * 2 + 60; }

    public void transcode(Path source, Path video, Path thumbnail) throws IOException, InterruptedException {
        run(List.of("-protocol_whitelist", "file", "-i", source.toString(), "-map", "0:v:0", "-map", "0:a:0?",
                "-vf", "scale=w='min(1280,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
                "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-movflags", "+faststart", "-map_metadata", "-1", video.toString()));
        run(List.of("-protocol_whitelist", "file", "-i", video.toString(), "-frames:v", "1",
                "-vf", "scale=320:-2", "-threads", "1", thumbnail.toString()));
        if (Files.size(video) == 0 || Files.size(thumbnail) == 0) throw new IOException("Empty video output");
    }

    private void run(List<String> options) throws IOException, InterruptedException {
        var command = new ArrayList<>(List.of(executable, "-nostdin", "-hide_banner", "-loglevel", "error", "-y"));
        command.addAll(options);
        var process = new ProcessBuilder(command).redirectOutput(ProcessBuilder.Redirect.DISCARD)
                .redirectError(ProcessBuilder.Redirect.DISCARD).start();
        try {
            if (!process.waitFor(timeout, TimeUnit.SECONDS)) throw new IOException("FFmpeg timed out");
            if (process.exitValue() != 0) throw new IOException("FFmpeg could not process the video");
        } finally {
            if (process.isAlive()) { process.destroyForcibly(); process.waitFor(5, TimeUnit.SECONDS); }
        }
    }
}
