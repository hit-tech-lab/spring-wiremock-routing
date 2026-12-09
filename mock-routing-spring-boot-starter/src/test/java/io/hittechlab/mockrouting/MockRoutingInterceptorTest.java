package io.hittechlab.mockrouting;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpRequest;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.mock.http.client.MockClientHttpResponse;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.net.URI;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

class MockRoutingInterceptorTest {

    private final MockRoutingInterceptor interceptor = new MockRoutingInterceptor("http://wiremock:8080/");
    private final AtomicReference<HttpRequest> sent = new AtomicReference<>();

    @AfterEach
    void clear() {
        RequestContextHolder.resetRequestAttributes();
    }

    private void incoming(String... headers) {
        MockHttpServletRequest req = new MockHttpServletRequest();
        for (int i = 0; i < headers.length; i += 2) req.addHeader(headers[i], headers[i + 1]);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(req));
    }

    private HttpRequest call(String url) throws Exception {
        MockClientHttpRequest out = new MockClientHttpRequest(HttpMethod.POST, URI.create(url));
        out.getHeaders().set("Authorization", "Bearer secret");
        try (ClientHttpResponse ignored = interceptor.intercept(out, new byte[0], (r, b) -> {
            sent.set(r);
            return new MockClientHttpResponse(new byte[0], 200);
        })) {
            return sent.get();
        }
    }

    @Test
    void noIncomingRequest_callsRealApi() throws Exception {
        assertThat(call("https://api.payment.com/v1/payments").getURI())
                .isEqualTo(URI.create("https://api.payment.com/v1/payments"));
    }

    @Test
    void noHeader_callsRealApi() throws Exception {
        incoming();
        HttpRequest r = call("https://api.payment.com/v1/payments");
        assertThat(r.getURI().getHost()).isEqualTo("api.payment.com");
        assertThat(r.getHeaders().getFirst("Authorization")).isEqualTo("Bearer secret");
    }

    @Test
    void hostListed_routesToMockServer_keepsQuery_stripsAuth_forwardsScenario() throws Exception {
        incoming("X-Mock", "api.sms.com, api.payment.com", "X-Mock-Scenario", "declined");
        HttpRequest r = call("https://api.payment.com/v1/payments?a=1&b=2");
        assertThat(r.getURI()).isEqualTo(URI.create("http://wiremock:8080/api.payment.com/v1/payments?a=1&b=2"));
        assertThat(r.getHeaders().getFirst("Authorization")).isNull();
        assertThat(r.getHeaders().getFirst("X-Mock-Scenario")).isEqualTo("declined");
    }

    @Test
    void hostNotListed_callsRealApi() throws Exception {
        incoming("X-Mock", "api.sms.com");
        assertThat(call("https://api.payment.com/v1/payments").getURI().getHost()).isEqualTo("api.payment.com");
    }

    @Test
    void wildcard_mocksEverything() throws Exception {
        incoming("X-Mock", "*");
        assertThat(call("https://api.payment.com/v1/payments").getURI().toString())
                .startsWith("http://wiremock:8080/api.payment.com/");
    }
}
