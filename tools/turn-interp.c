// Native side of turn-interp.mjs. Only use trusted R2 builds.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "wasm3.h"

enum { frames = 720, block = 8, band = 2540000, bytes = 192*352*4 };
typedef struct {
    IM3Runtime runtime;
    IM3Function draw;
    uint8_t *module;
    int turn;
} Arm;
static float poses[frames][3];

static void check(int ok, const char *message) {
    if (!ok) {
        fprintf(stderr, "turn-interp: %s\n", message);
        exit(1);
    }
}

static void call(M3Result result) {
    if (result) check(0, result);
}

static Arm open_arm(IM3Environment env, const char *file, const char *entry) {
    Arm arm = {0};
    FILE *f = fopen(file, "rb");
    check(f && !fseek(f, 0, SEEK_END), "cannot open Wasm");
    long n = ftell(f);
    check(n > 0 && n <= 16*1024*1024, "unexpected Wasm length");
    rewind(f);
    arm.module = malloc(n);
    check(arm.module && fread(arm.module, 1, n, f) == (size_t)n, "cannot read Wasm");
    fclose(f);
    arm.runtime = m3_NewRuntime(env, 256*1024, NULL);
    check(arm.runtime != NULL, "cannot allocate wasm3 runtime");
    IM3Module module;
    call(m3_ParseModule(env, &module, arm.module, n));
    call(m3_LoadModule(arm.runtime, module));
    IM3Function init;
    call(m3_FindFunction(&init, arm.runtime, "init"));
    call(m3_CallV(init));
    call(m3_FindFunction(&arm.draw, arm.runtime, entry));
    arm.turn = !strcmp(entry, "turn");
    check(m3_GetArgCount(arm.draw) == (arm.turn ? 6 : 7) &&
          m3_GetRetCount(arm.draw) == 1 && m3_GetRetType(arm.draw, 0) == c_m3Type_i32,
          "unexpected signature");
    for (unsigned i = 0; i < m3_GetArgCount(arm.draw); i++)
        check(m3_GetArgType(arm.draw, i) == (i && i < 6 ? c_m3Type_f32 : c_m3Type_i32),
              "unexpected parameter");
    return arm;
}

static void draw(Arm *a, int i) {
    const float *p = poses[i];
    if (a->turn) call(m3_CallV(a->draw, (int)p[0], p[1], p[2], 1., 0., .95f));
    else call(m3_CallV(a->draw, (int)p[0], p[1], p[2], 1., 0., .95f, 0));
}

// The V8 producer streams the complete upload rectangle for every pose.
// No comparisons, IPC or result copies in the subsequent timed passes.
static void verify(Arm *a, int arm) {
    static uint8_t expected[bytes];
    for (int i = 0; i < frames; i++) {
        check(fread(expected, 1, bytes, stdin) == bytes, "missing V8 pixels");
        draw(a, i);
        uint32_t p, size;
        call(m3_GetResultsV(a->draw, &p));
        uint8_t *memory = m3_GetMemory(a->runtime, &size, 0);
        check(p == band && memory && size == 43*65536, "expected R2 band and 43 pages");
        if (memcmp(expected, memory + band, bytes)) {
            fprintf(stderr, "wasm3/V8 mismatch at arm %d pose %d\n", arm, i);
            exit(1);
        }
    }
}

static long long now(void) {
    struct timespec t;
    check(!clock_gettime(CLOCK_THREAD_CPUTIME_ID, &t), "thread CPU clock unavailable");
    return t.tv_sec * 1000000000LL + t.tv_nsec;
}

int main(int argc, char **argv) {
    check(argc >= 4 && !(argc % 2), "expected rounds and module/entry pairs");
    int rounds = atoi(argv[1]), count = (argc - 2)/2;
    check(fread(poses, sizeof(poses), 1, stdin) == 1, "missing poses");
    IM3Environment env = m3_NewEnvironment();
    Arm *arms = calloc(count, sizeof(Arm));
    check(env && arms, "out of memory");
    for (int j = 0; j < count; j++) {
        arms[j] = open_arm(env, argv[2+2*j], argv[3+2*j]);
        verify(&arms[j], j);
    }
    for (int r = 0; r < rounds; r++)
        for (int i = 0; i < frames; i += block)
            for (int k = 0; k < count; k++) {
                int j = (r + i/block + k) % count;
                for (int t = i; t < i + block; t++) {
                    long long start = now();
                    draw(&arms[j], t);
                    printf("%d %d %lld\n", r, j, now() - start);
                }
            }
    for (int j = 0; j < count; j++) {
        m3_FreeRuntime(arms[j].runtime);
        free(arms[j].module);
    }
    free(arms);
    m3_FreeEnvironment(env);
    return 0;
}
