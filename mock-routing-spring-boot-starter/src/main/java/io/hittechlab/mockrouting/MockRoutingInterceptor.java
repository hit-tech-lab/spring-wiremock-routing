package io.hittechlab.mockrouting;

import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRequest;
import org.springframework.http.client.ClientHttpRequestExecution;
import org.springframework.http.client.ClientHttpRequestInterceptor;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.http.client.support.HttpRequestWrapper;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.io.IOException;
import java.net.URI;
import java.util.Arrays;
import java.util.List;

/**
 * Áp dụng cho MỌI lời gọi API external.
 *
 * Header từ tester:
 *   X-Mock:          api.payment.com,api.sms.com  (hoặc *)  → API nào cần mock
 *   X-Mock-Scenario: declined                                → kịch bản (chuyển tiếp sang mock server)
 *
 * Host có trong X-Mock  → https://api.payment.com/v1/payments  ⇒  {mock.server-url}/api.payment.com/v1/payments
 * Không có header       → gọi API thật như bình thường.
 */
public class MockRoutingInterceptor implements ClientHttpRequestInterceptor {

    public static final String HEADER_MOCK = "X-Mock";
    public static final String HEADER_SCENARIO = "X-Mock-Scenario";

    /** Header xác thực không cần gửi sang mock server. Bổ sung theo API của bạn. */
    private static final List<String> SENSITIVE_HEADERS =
            List.of(HttpHeaders.AUTHORIZATION, "X-Api-Key", HttpHeaders.COOKIE);

    private static final Logger log = LoggerFactory.getLogger(MockRoutingInterceptor.class);

    private final String mockServerUrl;

    public MockRoutingInterceptor(String mockServerUrl) {
        this.mockServerUrl = mockServerUrl.replaceAll("/+$", "");
    }

    @Override
    public ClientHttpResponse intercept(HttpRequest request, byte[] body,
                                        ClientHttpRequestExecution execution) throws IOException {
        HttpServletRequest incoming = currentIncomingRequest();
        if (incoming == null) {
            return execution.execute(request, body);            // cron, MQ... → gọi thật
        }

        URI original = request.getURI();
        if (!shouldMock(incoming.getHeader(HEADER_MOCK), original.getHost())) {
            return execution.execute(request, body);            // không yêu cầu mock → gọi thật
        }

        URI mockUri = URI.create(mockServerUrl + "/" + original.getHost() + original.getRawPath()
                + (original.getRawQuery() != null ? "?" + original.getRawQuery() : ""));
        log.info("[MOCK] {} {} -> {}", request.getMethod(), original, mockUri);

        HttpRequest mocked = new HttpRequestWrapper(request) {
            @Override public URI getURI() { return mockUri; }
        };
        SENSITIVE_HEADERS.forEach(mocked.getHeaders()::remove);
        String scenario = incoming.getHeader(HEADER_SCENARIO);
        if (scenario != null) {
            mocked.getHeaders().set(HEADER_SCENARIO, scenario); // WireMock dùng để chọn kịch bản
        }
        return execution.execute(mocked, body);
    }

    private static boolean shouldMock(String mockHosts, String host) {
        if (mockHosts == null || mockHosts.isBlank()) return false;
        return Arrays.stream(mockHosts.split(","))
                .map(String::trim)
                .anyMatch(h -> h.equals("*") || h.equalsIgnoreCase(host));
    }

    private static HttpServletRequest currentIncomingRequest() {
        return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes a
                ? a.getRequest() : null;
    }
}
