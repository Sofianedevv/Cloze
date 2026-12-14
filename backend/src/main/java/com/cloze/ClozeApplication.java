package com.cloze;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableAsync;

@SpringBootApplication
@EnableAsync
public class ClozeApplication {

    public static void main(String[] args) {
        SpringApplication.run(ClozeApplication.class, args);
    }
}
