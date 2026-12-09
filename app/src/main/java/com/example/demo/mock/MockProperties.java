package com.example.demo.mock;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Cấu hình mock (chỉ khai báo ở SIT/Dev):
 *   mock.enabled     bật/tắt
 *   mock.server-url  địa chỉ mock server (WireMock)
 */
@ConfigurationProperties(prefix = "mock")
public record MockProperties(boolean enabled, String serverUrl) {}
