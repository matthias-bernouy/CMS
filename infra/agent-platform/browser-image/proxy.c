#define _GNU_SOURCE
#include <arpa/inet.h>
#include <linux/vm_sockets.h>
#include <poll.h>
#include <net/if.h>
#include <sys/ioctl.h>
#include <string.h>
#include <signal.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <unistd.h>
static int forward(int from,int to) {
    char data[16384];ssize_t n=read(from,data,sizeof(data));
    if(n<=0){return -1;}
    for(ssize_t p=0;p<n;){ssize_t sent=write(to,data+p,(size_t)(n-p));if(sent<=0){return -1;}p+=sent;}
    return 0;
}
int main(int argc, char **argv){
    if(argc==2 && !strcmp(argv[1],"--loopback")){
        int fd=socket(AF_INET,SOCK_DGRAM,0);
        struct ifreq request={0};
        memcpy(request.ifr_name,"lo",3);
        if(fd<0 || ioctl(fd,SIOCGIFFLAGS,&request)<0){return 3;}
        request.ifr_flags |= IFF_UP;
        int result=ioctl(fd,SIOCSIFFLAGS,&request);
        close(fd);
        return result<0?4:0;
    }
    signal(SIGPIPE,SIG_IGN);signal(SIGCHLD,SIG_IGN);
    int server=socket(AF_INET,SOCK_STREAM|SOCK_CLOEXEC,0);
    struct sockaddr_in local={.sin_family=AF_INET,.sin_port=htons(3128),.sin_addr.s_addr=htonl(INADDR_LOOPBACK)};
    if(server<0||bind(server,(struct sockaddr*)&local,sizeof(local))||listen(server,16)){return 1;}
    for(;;){
        int client=accept4(server,NULL,NULL,SOCK_CLOEXEC);if(client<0){continue;}
        pid_t child=fork();if(child!=0){close(client);continue;}
        close(server);
        int peer=socket(AF_VSOCK,SOCK_STREAM|SOCK_CLOEXEC,0);
        struct sockaddr_vm host={.svm_family=AF_VSOCK,.svm_cid=VMADDR_CID_HOST,.svm_port=10002};
        if(peer<0||connect(peer,(struct sockaddr*)&host,sizeof(host))){_exit(2);}
        struct pollfd fds[]={{client,POLLIN,0},{peer,POLLIN,0}};
        for(;;){if(poll(fds,2,120000)<=0){break;}if((fds[0].revents&POLLIN)&&forward(client,peer)){break;}if((fds[1].revents&POLLIN)&&forward(peer,client)){break;}if((fds[0].revents|fds[1].revents)&(POLLHUP|POLLERR|POLLNVAL)){break;}}
        close(peer);close(client);_exit(0);
    }
}
