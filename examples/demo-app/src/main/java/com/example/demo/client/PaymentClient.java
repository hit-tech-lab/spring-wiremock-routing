package com.example.demo.client;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.util.Map;

/** Client gọi API thật — KHÔNG có dòng code nào liên quan tới mock. */
@Component
public class PaymentClient {

    private final RestClient client;

    public PaymentClient(RestClient.Builder builder, @Value("${external.payment.url}") String url) {
        this.client = builder.baseUrl(url).build();   // dùng Builder của Spring → tự có interceptor
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> pay(String orderId, long amount) {
        return client.post().uri("/v1/payments")
                .body(Map.of("orderId", orderId, "amount", amount))
                .retrieve().body(Map.class);
    }
}
