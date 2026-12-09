package io.hittechlab.mockrouting;

import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.client.RestClientCustomizer;
import org.springframework.boot.web.client.RestTemplateCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.util.Assert;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestTemplate;

/**
 * Chỉ được nạp khi {@code mock.enabled=true}. Production không khai báo, nên không có bean nào ở đây.
 * Đăng ký {@link MockRoutingInterceptor} cho mọi RestClient/RestTemplate tạo từ Builder do Spring inject.
 */
@AutoConfiguration
@ConditionalOnProperty(name = "mock.enabled", havingValue = "true")
@EnableConfigurationProperties(MockRoutingProperties.class)
public class MockRoutingAutoConfiguration {

    @Bean
    MockRoutingInterceptor mockRoutingInterceptor(MockRoutingProperties props) {
        Assert.hasText(props.serverUrl(), "mock.server-url là bắt buộc khi mock.enabled=true");
        return new MockRoutingInterceptor(props.serverUrl());
    }

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnClass(RestClient.class)
    static class RestClientMockRouting {
        @Bean
        RestClientCustomizer mockRoutingRestClientCustomizer(MockRoutingInterceptor interceptor) {
            return builder -> builder.requestInterceptor(interceptor);
        }
    }

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnClass(RestTemplate.class)
    static class RestTemplateMockRouting {
        @Bean
        RestTemplateCustomizer mockRoutingRestTemplateCustomizer(MockRoutingInterceptor interceptor) {
            return restTemplate -> restTemplate.getInterceptors().add(interceptor);
        }
    }
}
