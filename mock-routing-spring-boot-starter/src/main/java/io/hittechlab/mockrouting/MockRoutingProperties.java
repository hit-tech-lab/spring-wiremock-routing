package io.hittechlab.mockrouting;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Cấu hình mock routing. Chỉ khai báo ở SIT/Dev.
 *
 * <pre>
 * mock:
 *   enabled: true
 *   server-url: http://wiremock:8080
 * </pre>
 *
 * @param enabled   bật/tắt mock routing (mặc định tắt)
 * @param serverUrl địa chỉ mock server (WireMock)
 */
@ConfigurationProperties(prefix = "mock")
public record MockRoutingProperties(boolean enabled, String serverUrl) {}
