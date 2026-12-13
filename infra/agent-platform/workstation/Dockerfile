FROM oven/bun:1.4.5-debian@sha256:3dddea58e1f8f2240eca906b023fedb944f9a8352515a35309fd0c879fe00aaa AS bun
FROM mcr.microsoft.com/playwright@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579
USER root
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip python3-venv git build-essential pkg-config ripgrep jq zip unzip util-linux ca-certificates xz-utils sudo && rm -rf /var/lib/apt/lists/*
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY node.tar.xz /opt/ulvia-node.tar.xz
RUN echo '9d71dc178e15eb59247e7acfc863b1ad501d0c8feffbec81ff775d43cfb0e8f1  /opt/ulvia-node.tar.xz' | sha256sum -c - && mkdir /opt/node && tar -xJf /opt/ulvia-node.tar.xz -C /opt/node --strip-components=1 && rm /opt/ulvia-node.tar.xz && ln -sf /opt/node/bin/node /usr/local/bin/node && ln -sf /opt/node/bin/npm /usr/local/bin/npm && ln -sf /opt/node/bin/npx /usr/local/bin/npx
COPY libraries/ /opt/ulvia/libraries/
COPY worker.mjs cli-bridge.mjs /runtime/
COPY vsock-relay public-proxy /runtime/
COPY cli.mjs /usr/local/bin/ulvia
COPY env.mjs /usr/local/bin/ulvia-env
COPY browser.mjs /opt/ulvia/browser.mjs
COPY init.sh /init
RUN chmod 755 /init /runtime /runtime/vsock-relay /runtime/public-proxy /usr/local/bin/ulvia /usr/local/bin/ulvia-env && chmod 644 /runtime/*.mjs && chmod -R a+rX /opt/ulvia/libraries && ln -s /opt/ulvia/libraries/node_modules /node_modules && ln -s /opt/ulvia/libraries/node_modules/typescript/bin/tsc /usr/local/bin/tsc && ln -s /opt/ulvia/libraries/node_modules/@biomejs/biome/bin/biome /usr/local/bin/biome && mkdir -p /workspace /newroot /.oldroot && printf '#1000 ALL=(ALL:ALL) NOPASSWD: ALL\n' > /etc/sudoers.d/ulvia && chmod 440 /etc/sudoers.d/ulvia && printf 'Acquire::http::Proxy "http://127.0.0.1:3128";\nAcquire::https::Proxy "http://127.0.0.1:3128";\n' > /etc/apt/apt.conf.d/90-ulvia-proxy && sed -i 's|http://|https://|g' /etc/apt/sources.list.d/ubuntu.sources && dpkg-query -W -f='${binary:Package}\t${Version}\n' > /opt/ulvia/system-packages.tsv
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
WORKDIR /workspace
ENTRYPOINT ["/bin/true"]
