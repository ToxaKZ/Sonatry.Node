#include <stdint.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#ifndef TEST_ABI
#define TEST_ABI 1
#endif

static atomic_uint frees = 0;

uint32_t sonatry_core_abi_version(void) { return TEST_ABI; }

char *sonatry_core_call(const char *request) {
    if (strstr(request, "sleep")) usleep(150000);
    if (strstr(request, "null-response")) return NULL;
    char *response = malloc(128);
    if (strstr(request, "invalid-utf8")) { response[0] = (char)0xff; response[1] = 0; return response; }
    snprintf(response, 128, "{\"ok\":true,\"data\":{\"freedResponses\":%u,\"text\":\"Привет\"}}", atomic_load(&frees));
    return response;
}

void sonatry_core_free(char *response) {
    atomic_fetch_add(&frees, 1);
    free(response);
}

#ifdef TEST_CORE_READ
char *sonatry_core_read_audio(uint64_t engine, const char *session, float *samples, size_t capacity) {
    (void)session;
    char *response = malloc(512);
    if (engine == 1) {
        strcpy(response, "{\"ok\":true,\"data\":{\"frame\":null}}");
    } else if (capacity < 3) {
        strcpy(response, "{\"ok\":false,\"error\":{\"code\":\"buffer_too_small\",\"message\":\"Small buffer\"}}");
    } else {
        samples[0] = 0.25f; samples[1] = -0.25f; samples[2] = 0.75f;
        strcpy(response, "{\"ok\":true,\"data\":{\"frame\":{\"name\":\"archive\",\"nodeId\":\"source\",\"trackId\":\"file\",\"startSample\":0,\"sampleRate\":16000,\"channels\":1,\"sampleCount\":3}}}");
    }
    return response;
}
#endif
