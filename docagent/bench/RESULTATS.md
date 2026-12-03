# Benchmark DocAgent — 03/12/2026 21:38:17

## Rôle producteur (analyse, correction, détection, extraction)

| Modèle | Machine | **Global** | Cohérence | Correction | Extraction | Fiabilité | Validité JSON | Vitesse | Durée |
|---|---|---|---|---|---|---|---|---|---|
| gpt-oss-120b | terminator120 | **100** | 100 | 100 | 100 | 100 | 100 | 57.5 tok/s | 284.6 s |
| gpt-oss-20b | terminator | **94** | 88 | 86 | 100 | 100 | 100 | 91.3 tok/s | 125.8 s |
| qwen3:14b | pc | **92** | 78 | 100 | 94 | 100 | 100 | 84.3 tok/s | 149.2 s |
| phi4:14b | pc | **90** | 65 | 100 | 100 | 100 | 100 | 86 tok/s | 152.2 s |
| gemma3:12b | pc | **90** | 75 | 86 | 100 | 100 | 100 | 91.7 tok/s | 148.6 s |
| qwen3:8b | pc | **82** | 45 | 100 | 94 | 100 | 100 | 140.7 tok/s | 98.3 s |
| llama3.1:8b | pc | **79** | 53 | 72 | 94 | 100 | 100 | 149.8 tok/s | 59.5 s |
| mistral-nemo:12b | pc | **75** | 50 | 58 | 94 | 100 | 100 | 106.8 tok/s | 93.9 s |

## Rôle relecteur (vérification des alertes + second avis)

| Modèle | Machine | **Global** | Vérification | Fiabilité | Validité JSON | Vitesse | Durée |
|---|---|---|---|---|---|---|---|
| gpt-oss-120b | terminator120 | **100** | 100 | 100 | 100 | 57.5 tok/s | 284.6 s |
| qwen3:14b | pc | **92** | 86 | 100 | 100 | 84.3 tok/s | 149.2 s |
| gpt-oss-20b | terminator | **92** | 86 | 100 | 100 | 91.3 tok/s | 125.8 s |
| gemma3:12b | mac | **92** | 86 | 100 | 100 | 16 tok/s | 336.5 s |
| mistral-small3.2 | mac | **92** | 86 | 100 | 100 | 9.1 tok/s | 421.7 s |
| qwen3:8b | pc | **87** | 79 | 100 | 100 | 140.7 tok/s | 98.3 s |
| phi4:14b | pc | **87** | 79 | 100 | 100 | 86 tok/s | 152.2 s |
| mistral-nemo:12b | pc | **87** | 79 | 100 | 100 | 106.8 tok/s | 93.9 s |
| gemma3:12b | pc | **87** | 79 | 100 | 100 | 91.7 tok/s | 148.6 s |
| llama3.1:8b | pc | **70** | 50 | 100 | 100 | 149.8 tok/s | 59.5 s |

Notes sur 100. Producteur = 30 % cohérence (problèmes placés retrouvés, −10 par fausse alerte sur le document propre) + 20 % correction
(70 % fautes corrigées, 30 % faits conservés) + 20 % extraction + 20 % fiabilité (bon côté du seuil 50, écart fiable/douteux) + 10 % JSON valide.
Relecteur = 60 % alertes correctement confirmées ou écartées + 30 % fiabilité + 10 % JSON valide. Jeu de test : bench/cases.js.