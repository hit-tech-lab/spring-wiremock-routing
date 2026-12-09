package com.example.demo.mock;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.client.RestClientCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Chỉ được nạp khi mock.enabled=true (SIT/Dev). Production không có class này trong context. */
@Configuration
@ConditionalOnProperty(name = "mock.enabled", havingValue = "true")
@EnableConfigurationProperties(MockProperties.class)
public class MockRoutingConfig {

    @Bean
    RestClientCustomizer mockRoutingCustomizer(MockProperties props) {
        return builder -> builder.requestInterceptor(new MockRoutingInterceptor(props.serverUrl()));
    }
}
