package com.example.demo;

import com.example.demo.client.PaymentClient;
import com.example.demo.client.SmsClient;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClientResponseException;

import java.util.Map;

@RestController
public class OrderController {

    private final PaymentClient payment;
    private final SmsClient sms;

    public OrderController(PaymentClient payment, SmsClient sms) {
        this.payment = payment;
        this.sms = sms;
    }

    @PostMapping("/orders/{orderId}/checkout")
    public ResponseEntity<?> checkout(@PathVariable String orderId, @RequestParam long amount) {
        try {
            Map<String, Object> pay = payment.pay(orderId, amount);
            Map<String, Object> smsResult = sms.send("0900000000", "Order " + orderId + " paid");
            return ResponseEntity.ok(Map.of("orderId", orderId, "payment", pay, "sms", smsResult));
        } catch (RestClientResponseException e) {
            return ResponseEntity.status(502).body(Map.of("orderId", orderId, "status", "PAYMENT_FAILED",
                    "partnerStatus", e.getStatusCode().value(), "partnerBody", e.getResponseBodyAsString()));
        } catch (ResourceAccessException e) {
            return ResponseEntity.status(504).body(Map.of("orderId", orderId, "status", "PAYMENT_TIMEOUT"));
        }
    }
}
