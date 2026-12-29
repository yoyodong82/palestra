# Schede palestra

App personale per seguire le schede e segnare kg e ripetizioni. I dati degli allenamenti restano solo sul telefono.

## Cambiare le schede

Apri `schede.json` su GitHub, premi la matita, modifica e salva con **Commit changes**. L'app si aggiorna alla prima apertura con internet; possono servire alcuni minuti.

A fine ciclo aumenta di 1 il numero `ciclo`: l'app riparte dalla prima scheda e lo storico resta.

Campi di un esercizio:

| Campo | Significato |
|---|---|
| `nome` | Nome dell'esercizio. Se lo cambi, i carichi precedenti non vengono più proposti |
| `tipo` | `kg` = kg e ripetizioni, `rip` = solo ripetizioni, `secondi` = tenute, `spunta` = solo fatto o non fatto |
| `serie` | Numero di serie, senza virgolette |
| `rip` | Ripetizioni o secondi, per esempio `"6-8"` oppure `"10, 8, 8, 6"` |
| `pausa`, `nota`, `coppia` | Testi facoltativi |
| `obiettivo` | Testo libero mostrato al posto di serie e ripetizioni; serve per il tipo `spunta` |

Tra un esercizio e l'altro serve la virgola, dopo l'ultimo no. Il simbolo dei secondi si scrive `\"`. In caso di errore l'app lo segnala e continua a usare l'ultima versione valida.

## Foglio Google

Con **Storico > Collega Foglio Google** ogni scheda terminata viene inviata al tuo Foglio. Indirizzo e chiave restano solo sul telefono: non scriverli mai in questo repository.

## Copia dei dati

Storico > **Esporta CSV** crea un file per Excel, che serve anche da backup. Conserva il file originale e lavora in Excel su una copia. **Ripristina da un file** aggiunge le sedute mancanti senza toccare quelle presenti.

Cancellare i dati di Chrome per questo sito cancella anche lo storico: prima esporta.

## Caratteri

Barlow e Barlow Condensed, Copyright 2017 The Barlow Project Authors, licenza SIL Open Font License 1.1 (https://openfontlicense.org).
