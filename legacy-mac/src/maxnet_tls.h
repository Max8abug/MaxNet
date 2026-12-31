/* On top of Mbed TLS's own defaults. */
/* TLS 1.2 is what every web server speaks; leaving 1.3 out keeps this small. */
#undef MBEDTLS_SSL_PROTO_TLS1_3
#undef MBEDTLS_SSL_TLS1_3_COMPATIBILITY_MODE
#undef MBEDTLS_SSL_TLS1_3_KEY_EXCHANGE_MODE_PSK_ENABLED
#undef MBEDTLS_SSL_TLS1_3_KEY_EXCHANGE_MODE_EPHEMERAL_ENABLED
#undef MBEDTLS_SSL_TLS1_3_KEY_EXCHANGE_MODE_PSK_EPHEMERAL_ENABLED
#undef MBEDTLS_SSL_EARLY_DATA
/* Parts with values shared by every connection, which would then get in each other's way. */
#undef MBEDTLS_PSA_CRYPTO_C
#undef MBEDTLS_LMS_C
#undef MBEDTLS_SELF_TEST
#undef MBEDTLS_PSA_CRYPTO_STORAGE_C
#undef MBEDTLS_PSA_ITS_FILE_C
/* 10.6 has no clock_gettime, so bridge.c tells the time. */
#define MBEDTLS_PLATFORM_MS_TIME_ALT
