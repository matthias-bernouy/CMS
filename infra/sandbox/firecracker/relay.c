#define _GNU_SOURCE
#include <errno.h>
#include <linux/vm_sockets.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <unistd.h>

/* Fixed trusted proof relay; host framing/authorization stays outside the guest. */
static int forward(int source, int target) {
    char buffer[4096];
    ssize_t count = read(source, buffer, sizeof(buffer));
    if (count <= 0) {
        return -1;
    }
    ssize_t sent = 0;
    while (sent < count) {
        ssize_t part = write(target, buffer + sent, (size_t)(count - sent));
        if (part <= 0) {
            return -1;
        }
        sent += part;
    }
    return 0;
}
int main(int argc, char **argv) {
    if (argc < 2) {
        return 2;
    }
    signal(SIGPIPE, SIG_IGN);
    int input[2], output[2];
    if (pipe(input) || pipe(output)) {
        return 3;
    }
    pid_t worker = fork();
    if (worker < 0) {
        return 4;
    }
    if (worker == 0) {
        dup2(input[0], STDIN_FILENO);
        dup2(output[1], STDOUT_FILENO);
        /* Keep process diagnostics on the serial console, outside JSON frames. */
        close(input[0]);
        close(input[1]);
        close(output[0]);
        close(output[1]);
        execv(argv[1], argv + 1);
        _exit(5);
    }
    close(input[0]);
    close(output[1]);
    int server = socket(AF_VSOCK, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (server < 0) {
        return 6;
    }
    struct sockaddr_vm address = {0};
    address.svm_family = AF_VSOCK;
    address.svm_cid = VMADDR_CID_ANY;
    address.svm_port = 10001;
    if (bind(server, (struct sockaddr *)&address, sizeof(address)) || listen(server, 1)) {
        return 7;
    }
    int connection = -1;
    for (;;) {
        struct pollfd fds[] = {{server, POLLIN, 0}, {output[0], POLLIN, 0}, {connection, POLLIN, 0}};
        if (poll(fds, 3, -1) < 0) {
            if (errno == EINTR) {
                continue;
            }
            return 8;
        }
        if (connection >= 0 && (fds[2].revents & (POLLERR | POLLHUP | POLLNVAL))) {
            close(connection);
            connection = -1;
        }
        if (connection >= 0 && (fds[2].revents & POLLIN)) {
            if (forward(connection, input[1])) {
                close(connection);
            connection = -1;
            }
        }
        if (fds[0].revents & POLLIN) {
            int next = accept4(server, NULL, NULL, SOCK_CLOEXEC);
            if (next >= 0) {
                if (connection >= 0) {
                    close(connection);
                }
                connection = next;
            }
        }
        if (fds[1].revents & (POLLERR | POLLHUP)) {
            return 9;
        }
        if (fds[1].revents & POLLIN) {
            if (connection < 0) {
                char discarded[4096];
                if (read(output[0], discarded, sizeof(discarded)) <= 0) {
                    return 10;
                }
            } else if (forward(output[0], connection)) {
                close(connection);
            connection = -1;
            }
        }

    }
}
