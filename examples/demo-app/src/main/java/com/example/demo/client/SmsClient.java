package com.example.demo.client;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.util.Map;

@Component
public class SmsClient {

    private final RestClient client;

    public SmsClient(RestClient.Builder builder, @Value("${external.sms.url}") String url) {
        this.client = builder.baseUrl(url).build();
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> send(String phone, String text) {
        return client.post().uri("/v1/send")
                .body(Map.of("phone", phone, "text", text))
                .retrieve().body(Map.class);
    }
}
