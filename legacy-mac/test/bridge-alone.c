/* The bridge without the app around it, for legacy-mac/test/bridge.test.mjs. */
#include "../src/bridge.h"
#include <stdio.h>
#include <unistd.h>
int main(int count, char **given) {
    char problem[200] = "";
    int port = count == 4 ? bridge_start(given[1], given[2], given[3], problem, sizeof problem) : 0;
    printf("%d %s\n", port, problem);
    fflush(stdout);
    while (port) pause();
    return 1;
}
