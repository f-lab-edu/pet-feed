package com.petfeed.media;

import com.petfeed.media.service.VideoTranscoder;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
import static org.assertj.core.api.Assertions.*;

@EnabledIfEnvironmentVariable(named = "FFMPEG_PATH", matches = ".+")
class VideoTranscoderIntegrationTest {
    @TempDir Path directory;

    @Test void realFfmpegProducesPlayableMp4AndJpegThumbnail() throws Exception {
        String ffmpeg = System.getenv("FFMPEG_PATH");
        Path source = directory.resolve("source.mp4");
        Path output = directory.resolve("processed.mp4");
        Path thumbnail = directory.resolve("thumbnail.jpg");
        var fixture = new ProcessBuilder(ffmpeg, "-nostdin", "-y", "-f", "lavfi", "-i",
                "testsrc=size=160x120:rate=10", "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", source.toString())
                .redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start();
        try {
            assertThat(fixture.waitFor(30, TimeUnit.SECONDS)).isTrue();
            assertThat(fixture.exitValue()).isZero();
        } finally { if (fixture.isAlive()) fixture.destroyForcibly(); }
        new VideoTranscoder(ffmpeg, 30).transcode(source, output, thumbnail);
        assertThat(Files.size(output)).isPositive();
        assertThat(ImageIO.read(thumbnail.toFile()).getWidth()).isEqualTo(320);
        var decode = new ProcessBuilder(ffmpeg, "-nostdin", "-v", "error", "-xerror", "-i", output.toString(), "-f", "null", "-")
                .redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start();
        try {
            assertThat(decode.waitFor(30, TimeUnit.SECONDS)).isTrue();
            assertThat(decode.exitValue()).isZero();
        } finally { if (decode.isAlive()) decode.destroyForcibly(); }
    }
}
