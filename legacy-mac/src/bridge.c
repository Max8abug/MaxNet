#include "bridge.h"

#include <arpa/inet.h>
#include <ctype.h>
#include <errno.h>
#include <netdb.h>
#include <netinet/in.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#include "mbedtls/ctr_drbg.h"
#include "mbedtls/entropy.h"
#include "mbedtls/error.h"
#include "mbedtls/platform_time.h"
#include "mbedtls/ssl.h"
#include "mbedtls/x509_crt.h"

#define HEAD_MAX 65536
#define BODY_MAX (12L * 1024 * 1024)
#define PORT_WANTED 48613 /* the same every time, so the address stays the same */

static char site_host[256], site_port[8], here[64];

/* Everything one secure connection needs. Mbed TLS works values out inside its certificates as it
   goes, so connections made at the same time must not share them. WebKit opens six at most. */
#define LANES 6
typedef struct {
    mbedtls_x509_crt roots;
    mbedtls_ssl_config tls;
    mbedtls_entropy_context entropy;
    mbedtls_ctr_drbg_context random_source;
    int ready, busy;
} Lane;
static Lane lanes[LANES];
static pthread_mutex_t lanes_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t lane_free = PTHREAD_COND_INITIALIZER;
static char trusted_file[1024];

mbedtls_ms_time_t mbedtls_ms_time(void) {
    struct timeval now;
    gettimeofday(&now, NULL);
    return (mbedtls_ms_time_t) now.tv_sec * 1000 + now.tv_usec / 1000;
}

/* ---- small helpers ------------------------------------------------------ */

typedef struct { char *data; size_t length, room; } Text;

static int add(Text *text, const char *data, size_t length) {
    if (text->length + length + 1 > text->room) {
        size_t room = (text->length + length + 1) * 2;
        char *bigger = realloc(text->data, room);
        if (!bigger) return -1;
        text->data = bigger;
        text->room = room;
    }
    memcpy(text->data + text->length, data, length);
    text->length += length;
    text->data[text->length] = 0;
    return 0;
}
static int add_text(Text *text, const char *data) { return add(text, data, strlen(data)); }

static int send_all(int to, const char *data, size_t length) {
    while (length) {
        ssize_t sent = send(to, data, length, 0);
        if (sent < 0 && errno == EINTR) continue;
        if (sent <= 0) return -1;
        data += sent;
        length -= (size_t) sent;
    }
    return 0;
}

static void quiet(int fd, int seconds) {
    struct timeval wait = { seconds, 0 };
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &wait, sizeof wait);
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &wait, sizeof wait);
#ifdef SO_NOSIGPIPE
    { int on = 1; setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on); }
#endif
}

static void answer(int to, const char *status, const char *message) {
    char head[256];
    snprintf(head, sizeof head, "HTTP/1.1 %s\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: %lu\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        status, (unsigned long) strlen(message));
    if (!send_all(to, head, strlen(head))) send_all(to, message, strlen(message));
}

/* Is this header line the one called name? Gives its value. */
static const char *header(const char *line, const char *name) {
    size_t length = strlen(name);
    if (strncasecmp(line, name, length) || line[length] != ':') return NULL;
    line += length + 1;
    while (*line == ' ' || *line == '\t') line++;
    return line;
}

/* ---- the secure connection ---------------------------------------------- */

static int prepare(Lane *lane) {
    int result;
    if (lane->ready) return 0;
    mbedtls_x509_crt_init(&lane->roots);
    mbedtls_ssl_config_init(&lane->tls);
    mbedtls_entropy_init(&lane->entropy);
    mbedtls_ctr_drbg_init(&lane->random_source);
    /* More than 0 means that some of the list wasn't understood, which is fine. */
    if ((result = mbedtls_x509_crt_parse_file(&lane->roots, trusted_file)) < 0
        || (result = mbedtls_ctr_drbg_seed(&lane->random_source, mbedtls_entropy_func, &lane->entropy, (const unsigned char *) "maxnet", 6))
        || (result = mbedtls_ssl_config_defaults(&lane->tls, MBEDTLS_SSL_IS_CLIENT, MBEDTLS_SSL_TRANSPORT_STREAM, MBEDTLS_SSL_PRESET_DEFAULT))) {
        mbedtls_ssl_config_free(&lane->tls);
        mbedtls_ctr_drbg_free(&lane->random_source);
        mbedtls_entropy_free(&lane->entropy);
        mbedtls_x509_crt_free(&lane->roots);
        return result;
    }
    mbedtls_ssl_conf_authmode(&lane->tls, MBEDTLS_SSL_VERIFY_REQUIRED);
    mbedtls_ssl_conf_ca_chain(&lane->tls, &lane->roots, NULL);
    mbedtls_ssl_conf_rng(&lane->tls, mbedtls_ctr_drbg_random, &lane->random_source);
    lane->ready = 1;
    return 0;
}

static Lane *take_lane(void) {
    int i;
    pthread_mutex_lock(&lanes_lock);
    for (;;) {
        for (i = 0; i < LANES; i++) if (!lanes[i].busy) {
            lanes[i].busy = 1;
            pthread_mutex_unlock(&lanes_lock);
            return &lanes[i];
        }
        pthread_cond_wait(&lane_free, &lanes_lock);
    }
}
static void give_back(Lane *lane) {
    if (!lane) return;
    pthread_mutex_lock(&lanes_lock);
    lane->busy = 0;
    pthread_cond_signal(&lane_free);
    pthread_mutex_unlock(&lanes_lock);
}

static int raw_send(void *fd, const unsigned char *data, size_t length) {
    ssize_t sent;
    do sent = send(*(int *) fd, data, length, 0); while (sent < 0 && errno == EINTR);
    return sent < 0 ? MBEDTLS_ERR_SSL_INTERNAL_ERROR : (int) sent;
}
static int raw_receive(void *fd, unsigned char *data, size_t length) {
    ssize_t got;
    do got = recv(*(int *) fd, data, length, 0); while (got < 0 && errno == EINTR);
    if (got < 0) return errno == EAGAIN || errno == EWOULDBLOCK ? MBEDTLS_ERR_SSL_TIMEOUT : MBEDTLS_ERR_SSL_CONN_EOF;
    return (int) got;
}

static int reach_site(void) {
    struct addrinfo hints, *found = NULL, *one;
    int fd = -1;
    memset(&hints, 0, sizeof hints);
    hints.ai_socktype = SOCK_STREAM;
    if (getaddrinfo(site_host, site_port, &hints, &found)) return -1;
    for (one = found; one; one = one->ai_next) {
        fd = socket(one->ai_family, one->ai_socktype, one->ai_protocol);
        if (fd < 0) continue;
        quiet(fd, 30);
        if (!connect(fd, one->ai_addr, one->ai_addrlen)) break;
        close(fd);
        fd = -1;
    }
    freeaddrinfo(found);
    return fd;
}

static int write_all(mbedtls_ssl_context *ssl, const char *data, size_t length) {
    while (length) {
        int sent = mbedtls_ssl_write(ssl, (const unsigned char *) data, length);
        if (sent == MBEDTLS_ERR_SSL_WANT_READ || sent == MBEDTLS_ERR_SSL_WANT_WRITE) continue;
        if (sent <= 0) return -1;
        data += sent;
        length -= (size_t) sent;
    }
    return 0;
}

/* ---- one request -------------------------------------------------------- */

/* The site's cookies are for secure connections only, and this short hop inside the Mac is not one. */
static int add_cookie(Text *out, const char *line) {
    const char *part = line;
    while (*part) {
        const char *end = strchr(part, ';');
        size_t length = end ? (size_t) (end - part) : strlen(part);
        const char *word = part;
        while (word < part + length && *word == ' ') word++;
        if (part == line || (strncasecmp(word, "secure", 6) && strncasecmp(word, "domain=", 7)
                && strncasecmp(word, "samesite=", 9))) {
            if (part != line && add_text(out, ";")) return -1;
            if (add(out, part, length)) return -1;
        }
        if (!end) break;
        part = end + 1;
    }
    return add_text(out, "\r\n");
}

/* Turns the site's own address in a header into this app's, or the other way round. */
static int add_moved(Text *out, const char *name, const char *value, const char *from, const char *to) {
    size_t length = strlen(from);
    if (add_text(out, name) || add_text(out, ": ")) return -1;
    if (!strncasecmp(value, from, length) && (!value[length] || value[length] == '/')) {
        if (add_text(out, to)) return -1;
        value += length;
    }
    return add_text(out, value) || add_text(out, "\r\n");
}

static char *next_line(char **at) {
    char *line = *at, *end = strstr(line, "\r\n");
    if (!end || end == line) return NULL;
    *end = 0;
    *at = end + 2;
    return line;
}

static void pass_answer(mbedtls_ssl_context *ssl, int browser, const char *site) {
    Text head = { 0, 0, 0 }, out = { 0, 0, 0 };
    char buffer[16384], *end = NULL, *at, *line;
    const char *value;
    int got, begun = 0;
    while (!end && head.length < HEAD_MAX) {
        got = mbedtls_ssl_read(ssl, (unsigned char *) buffer, sizeof buffer);
        if (got == MBEDTLS_ERR_SSL_WANT_READ || got == MBEDTLS_ERR_SSL_WANT_WRITE) continue;
        if (got <= 0 || add(&head, buffer, (size_t) got)) break;
        end = strstr(head.data, "\r\n\r\n");
    }
    if (!end) { answer(browser, "502 Bad Gateway", "MaxNet did not answer. Try again in a moment."); goto done; }
    {
        size_t rest = head.length - (size_t) (end + 4 - head.data);
        at = head.data;
        while ((line = next_line(&at))) {
            if (header(line, "Connection") || header(line, "Keep-Alive") || header(line, "Strict-Transport-Security") || header(line, "Alt-Svc")
                || header(line, "Upgrade")) continue;
            if (header(line, "Set-Cookie")) { if (add_cookie(&out, line)) goto done; continue; }
            if ((value = header(line, "Location"))) { if (add_moved(&out, "Location", value, site, here)) goto done; continue; }
            if (add_text(&out, line) || add_text(&out, "\r\n")) goto done;
        }
        if (add_text(&out, "Connection: close\r\n\r\n") || add(&out, end + 4, rest)) goto done;
    }
    begun = !send_all(browser, out.data, out.length);
    while (begun) {
        got = mbedtls_ssl_read(ssl, (unsigned char *) buffer, sizeof buffer);
        if (got == MBEDTLS_ERR_SSL_WANT_READ || got == MBEDTLS_ERR_SSL_WANT_WRITE) continue;
        if (got <= 0 || send_all(browser, buffer, (size_t) got)) break;
    }
done:
    free(head.data);
    free(out.data);
}

static void handle(int browser) {
    Text head = { 0, 0, 0 }, out = { 0, 0, 0 };
    char buffer[16384], site[300], *end = NULL, *at, *line;
    const char *value;
    long body = 0;
    size_t early;
    int for_us = 0, fd = -1, result;
    mbedtls_ssl_context ssl;
    Lane *lane = NULL;
    mbedtls_ssl_init(&ssl);

    while (!end && head.length < HEAD_MAX) {
        ssize_t got = recv(browser, buffer, sizeof buffer, 0);
        if (got < 0 && errno == EINTR) continue;
        if (got <= 0 || add(&head, buffer, (size_t) got)) goto done;
        end = strstr(head.data, "\r\n\r\n");
    }
    if (!end) { answer(browser, "431 Request Header Fields Too Large", "That request is too long."); goto done; }
    early = head.length - (size_t) (end + 4 - head.data);

    snprintf(site, sizeof site, "https://%s%s%s", site_host, strcmp(site_port, "443") ? ":" : "", strcmp(site_port, "443") ? site_port : "");
    at = head.data;
    line = next_line(&at);
    if (!line || !strchr(line, ' ') || strchr(line, ' ')[1] != '/') { answer(browser, "400 Bad Request", "Not a page of MaxNet."); goto done; }
    if (add_text(&out, line) || add_text(&out, "\r\nHost: ") || add_text(&out, site + 8) || add_text(&out, "\r\n")) goto done;
    while ((line = next_line(&at))) {
        if ((value = header(line, "Host"))) { for_us = !strcmp(value, here + 7); continue; }
        if (header(line, "Connection") || header(line, "Proxy-Connection") || header(line, "Keep-Alive") || header(line, "Upgrade")
            || header(line, "Expect")) continue;
        if (header(line, "Transfer-Encoding")) { answer(browser, "411 Length Required", "That request can't be sent."); goto done; }
        if ((value = header(line, "Content-Length"))) body = atol(value);
        if ((value = header(line, "Origin"))) {
            /* Only this app's own page may use the bridge. */
            if (strcmp(value, here)) { for_us = 0; break; }
            if (add_moved(&out, "Origin", value, here, site)) goto done;
            continue;
        }
        if ((value = header(line, "Referer"))) { if (add_moved(&out, "Referer", value, here, site)) goto done; continue; }
        if (add_text(&out, line) || add_text(&out, "\r\n")) goto done;
    }
    if (!for_us) { answer(browser, "403 Forbidden", "This address is only for the MaxNet app."); goto done; }
    if (body < 0 || body > BODY_MAX || early > (size_t) body) { answer(browser, "413 Request Entity Too Large", "That is too large to send."); goto done; }
    if (add_text(&out, "Connection: close\r\n\r\n") || add(&out, end + 4, early)) goto done;

    fd = reach_site();
    if (fd < 0) { answer(browser, "502 Bad Gateway", "MaxNet can't be reached. Check this Mac's internet connection, or the site may be down."); goto done; }
    lane = take_lane();
    if (prepare(lane)) { answer(browser, "502 Bad Gateway", "Secure connections couldn't be set up."); goto done; }
    if (mbedtls_ssl_setup(&ssl, &lane->tls) || mbedtls_ssl_set_hostname(&ssl, site_host)) goto done;
    mbedtls_ssl_set_bio(&ssl, &fd, raw_send, raw_receive, NULL);
    do result = mbedtls_ssl_handshake(&ssl); while (result == MBEDTLS_ERR_SSL_WANT_READ || result == MBEDTLS_ERR_SSL_WANT_WRITE);
    if (result) {
        unsigned flags = mbedtls_ssl_get_verify_result(&ssl);
        if (flags != 0xffffffffu && flags & (MBEDTLS_X509_BADCERT_EXPIRED | MBEDTLS_X509_BADCERT_FUTURE))
            answer(browser, "502 Bad Gateway", "MaxNet's certificate isn't valid today. Check that this Mac's date and time are right (System Preferences, Date & Time).");
        else if (flags != 0xffffffffu && flags)
            answer(browser, "502 Bad Gateway", "The site that answered couldn't prove that it is MaxNet, so nothing was sent.");
        else {
            snprintf(buffer, sizeof buffer, "A secure connection to MaxNet couldn't be made (error -0x%04x).", (unsigned) -result);
            answer(browser, "502 Bad Gateway", buffer);
        }
        goto done;
    }
    if (write_all(&ssl, out.data, out.length)) goto done;
    body -= (long) early;
    while (body > 0) {
        ssize_t got = recv(browser, buffer, body < (long) sizeof buffer ? (size_t) body : sizeof buffer, 0);
        if (got < 0 && errno == EINTR) continue;
        if (got <= 0 || write_all(&ssl, buffer, (size_t) got)) goto done;
        body -= got;
    }
    pass_answer(&ssl, browser, site);
    mbedtls_ssl_close_notify(&ssl);
done:
    mbedtls_ssl_free(&ssl);
    give_back(lane);
    if (fd >= 0) close(fd);
    free(head.data);
    free(out.data);
}

static void *one_browser(void *given) {
    int browser = (int) (long) given;
    quiet(browser, 60);
    handle(browser);
    shutdown(browser, SHUT_WR);
    close(browser);
    return NULL;
}

static void *listen_forever(void *given) {
    int door = (int) (long) given;
    pthread_attr_t apart;
    pthread_attr_init(&apart);
    pthread_attr_setdetachstate(&apart, PTHREAD_CREATE_DETACHED);
    pthread_attr_setstacksize(&apart, 1024 * 1024);
    for (;;) {
        pthread_t thread;
        int browser = accept(door, NULL, NULL);
        if (browser < 0) { if (errno != EINTR) usleep(100000); continue; }
        if (pthread_create(&thread, &apart, one_browser, (void *) (long) browser)) close(browser);
    }
    return NULL;
}

int bridge_start(const char *host, const char *port, const char *trusted, char *problem, unsigned long size) {
    struct sockaddr_in address;
    socklen_t length = sizeof address;
    pthread_t thread;
    int door, on = 1, result;
    signal(SIGPIPE, SIG_IGN);
    snprintf(site_host, sizeof site_host, "%s", host);
    snprintf(site_port, sizeof site_port, "%s", port);

    snprintf(trusted_file, sizeof trusted_file, "%s", trusted);
    if ((result = prepare(&lanes[0]))) {
        snprintf(problem, size, "Secure connections couldn't be set up (error -0x%04x).", (unsigned) -result);
        return 0;
    }

    door = socket(AF_INET, SOCK_STREAM, 0);
    setsockopt(door, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
    memset(&address, 0, sizeof address);
    address.sin_family = AF_INET;
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    address.sin_port = htons(PORT_WANTED);
    if (bind(door, (struct sockaddr *) &address, sizeof address)) {
        address.sin_port = 0;
        if (bind(door, (struct sockaddr *) &address, sizeof address)) { snprintf(problem, size, "This Mac didn't let the app open its own connection."); return 0; }
    }
    result = listen(door, 32) || getsockname(door, (struct sockaddr *) &address, &length);
    snprintf(here, sizeof here, "http://127.0.0.1:%d", ntohs(address.sin_port));
    if (result || pthread_create(&thread, NULL, listen_forever, (void *) (long) door)) {
        snprintf(problem, size, "The app's own connection couldn't be started.");
        close(door);
        return 0;
    }
    pthread_detach(thread);
    return ntohs(address.sin_port);
}
