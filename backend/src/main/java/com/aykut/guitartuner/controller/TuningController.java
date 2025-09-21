package com.aykut.guitartuner.controller;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping(path = "/api/tunings", produces = MediaType.APPLICATION_JSON_VALUE)
@CrossOrigin(origins = "*") // Geliştirme için açık bırakıldı
public class TuningController {

    @GetMapping
    public List<Map<String, Object>> listTunings() {
        return List.of(
                Map.of(
                        "name", "standard",
                        "displayName", "Standart (E A D G B E)",
                        "strings", 6,
                        "description", "E2 A2 D3 G3 B3 E4"
                )
        );
    }

    @GetMapping("/standard")
    public Map<String, Object> standardTuning() {
        return Map.of(
                "name", "standard",
                "displayName", "Standart (E A D G B E)",
                "notes", List.of(
                        Map.of("string", 6, "note", "E2", "frequency", 82.41),
                        Map.of("string", 5, "note", "A2", "frequency", 110.00),
                        Map.of("string", 4, "note", "D3", "frequency", 146.83),
                        Map.of("string", 3, "note", "G3", "frequency", 196.00),
                        Map.of("string", 2, "note", "B3", "frequency", 246.94),
                        Map.of("string", 1, "note", "E4", "frequency", 329.63)
                )
        );
    }
}

