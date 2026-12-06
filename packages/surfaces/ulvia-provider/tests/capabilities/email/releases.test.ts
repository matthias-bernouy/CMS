import { compareContractReleases } from "@bernouy/ulvia-contracts/compatibility";
import { expect, test } from "bun:test";
import {
    compileOfficialFeatures,
    compileOfficialManifest,
    compileRetainedFeatures,
} from "@bernouy/ulvia-provider/build";
import { InMemoryReleaseCatalogue, publishContractSet } from "@bernouy/repository/contracts/catalogue";

// Reviewed current releases; historical execution compatibility is verified separately.
const releaseDigests = {
    "ulvia/cms.emailer": "sha256:a235f01b1fec08716ea722caccc6bc56974b15e449b2f41b0559e4ea686b70ed",
    "ulvia/cms.emailer.smtp": "sha256:ae8b92cd8a685c163229e1c2326c6a687546dd2488dc88a4295eff30e6b256c1",
    "ulvia/cms.email-templates": "sha256:bc8ced246180f12a2b5942560167611c5391a74be273ee5e23f209aa931f7c8c",
    "ulvia/cms.forms": "sha256:52f044ee58e200572f1953e7358b6446549acec38dcdcef5e63b02e64fe374b6",
    "ulvia/cms.events": "sha256:efb8e3c17c04a2f49a8ced1afae86a4d5a8d820c45c8d6c9ecd354d0c7903c43",
    "ulvia/cms.workflows": "sha256:262ff8272e540a5ee6f641f4416a2435a77015dea6bf9ed0330f8a6edd1ba30d",
    "ulvia/cms.access": "sha256:3e8189f1023bf4be12c3385aa113bbe806022b5cf2903d88d80e27b2e394fc3c",
    "ulvia/cms.content": "sha256:ea03d36d405ddd0246be873dc25fee75512e0f6381a7df63f7e1175ba6fddca9",
    "ulvia/cms.authoring": "sha256:a29d2198f2b07914107bba2a5a54fa5970059dca5af6adabc01d2a665a0ccc00",
    "ulvia/cms.secrets": "sha256:358b2e7e889f656320dd824a698c425a500211ea80695d120e5f4effe1255c08",
    "ulvia/cms.files": "sha256:f5be7d20f375d96cc97d4454bdb570fc87fabe755dff1850cbaeb26e508809a8",
    "ulvia/cms.observability": "sha256:113758c81e4cdc774bba95c8f136a3a9650be5b6d59412ef51383bd15dd2de45",
    "ulvia/provider.connections": "sha256:0cfc85a809d4078e5e95adc94d023d65fa6d626074093f1a880090ce02b8f9f2",
    "ulvia/repository": "sha256:69f613b8f633ae14d5e20f0eca8d6080b8406eaac86ea4cf4c5fcbda74a6a40f",
    "ulvia/cms.installations": "sha256:822f7d8d0f467e59b980ced5bd9697ea6d2fb4a08163a57f7c6cd740575ac843",
    "ulvia/cms.hosting": "sha256:3fff2f35423060e511f08519f0c48ee4e6413352fc04f55bbe47f15112f4d766",
    "ulvia/provider.routing": "sha256:0e312b93bdd939df59e4b837aba02be5f0b750485cf88db41fcec0411cdd9437",
    "ulvia/cluster.logs": "sha256:72097b513bf036bc8ad7192f4be59651420dd99c659be631e46b5b33eaf62132",
    "ulvia/provider.tls": "sha256:41dbd3a81aa4d4d6eea2053c5dc7f097ac7003cd683a0c86341fbc4fb5bafa01",
    "ulvia/provider.cms-instances": "sha256:789d38661b21df1db1b36f4c616aa21c5d3456d235c5ee85555c1691b4f80f1b",
} as const;

test("SDK definitions preserve every released schema, mock, binding, document digest and parent pin", async () => {
    const compiled = await compileOfficialFeatures();
    expect(Object.fromEntries(compiled.contracts.map(({ release, digest }) => [release.contractId, digest]))).toEqual(
        releaseDigests,
    );
});

test("generated manifest claims the exact SDK implementation inventory", async () => {
    const catalogue = new InMemoryReleaseCatalogue();
    const compiled = await compileOfficialFeatures();
    await publishContractSet(catalogue, compiled.contracts);
    const manifest = await compileOfficialManifest(catalogue, compiled);
    expect(manifest.manifest.version).toBe("1.17.0");
    expect(manifest.manifest.implementations).toHaveLength(18);
    expect(
        manifest.manifest.implementations
            .find((pin) => pin.contractId === "ulvia/cms.forms")!
            .requires.map(({ versionRange, ...requirement }) => ({
                ...requirement,
                versionRange: String(versionRange),
            })),
    ).toEqual([
        { contractId: "ulvia/cms.events", capabilityId: "events.publish", versionRange: "^1.0.0", optional: false },
    ]);
    for (const implementation of manifest.manifest.implementations) {
        expect(implementation.digest).toBe(releaseDigests[implementation.contractId as keyof typeof releaseDigests]);
    }
});

test("Hosting 1.0 remains executable with its eight exact capabilities before explicit upgrade", async () => {
    const builds = await compileRetainedFeatures();
    const hosting = builds.find((build) =>
        build.implementations.some((pin) => pin.contractId === "ulvia/cms.hosting" && pin.version === "1.0.0"),
    );
    expect(hosting).toBeDefined();
    expect(hosting!.implementations[0]!.digest).toBe(
        "sha256:afa1b95ffb2cb7c23f3c233bb195cdeb0bb9026abfd0df933a9ff2798c99144c",
    );
    expect(hosting!.contracts[0]!.release.capabilities).toHaveLength(8);
    expect(hosting!.contracts[0]!.release.capabilities.some(({ id }) => id.startsWith("zones."))).toBe(false);
});

test("Hosting 1.1 retains its twelve exact capabilities and exposes primary election only after explicit upgrade", async () => {
    const retained = (await compileRetainedFeatures()).find((build) =>
        build.implementations.some((pin) => pin.contractId === "ulvia/cms.hosting" && pin.version === "1.1.0"),
    )!.contracts[0]!;
    expect(retained.digest).toBe("sha256:89bfdbd3cbc8e66b334f2e93986008185036118d217dd76837433bc3a4b10d66");
    expect(retained.release.capabilities).toHaveLength(12);
    const current = (await compileOfficialFeatures()).contracts.find(
        ({ release }) => release.contractId === "ulvia/cms.hosting",
    )!;
    expect(current.release.capabilities.filter(({ id }) => id !== "instances.set-primary-domain")).toEqual([
        ...retained.release.capabilities,
    ]);
    expect(retained.release.capabilities.some(({ id }) => id === "instances.set-primary-domain")).toBe(false);
});

test("prior Content, Repository, Authoring and Installations releases retain exact execution pins before explicit upgrades", async () => {
    const builds = await compileRetainedFeatures();
    for (const [contractId, version, digest] of [
        ["ulvia/cms.content", "1.1.0", "sha256:4191a38c7c20104b78cf0340354b194f00e183dbd71e75a3a5eb4e4e13d13353"],
        ["ulvia/cms.content", "1.2.0", "sha256:3aac9d6c0b8e19ea6d055d8453f6d0f4cf2330335a522efa7a328c8f532e80a8"],
        ["ulvia/cms.authoring", "1.2.3", "sha256:aed49f5287efa5fe4c7caed68515a4d7a66411ba0893403cd19bfbc0e4499abc"],
        ["ulvia/repository", "1.2.0", "sha256:fc0cff55733f2bd4f4ce77871ccb95893793f9a8f4965cf47bd31bf4c1cea6a2"],
        ["ulvia/cms.installations", "1.4.0", "sha256:dbfaafe02234c64828b1fc8b0ced559a6ec75ebe185db6ade639def9edcd876f"],
        ["ulvia/cms.installations", "1.4.2", "sha256:59f764502bde4b642609b6bd4d0cf3b7d0ba58444972cb48027a8b1ddb2acdf1"],
        ["ulvia/cms.installations", "1.4.1", "sha256:0909a87318692b8753c9931955ea98816cce8256dc0eb185787b525d3c597754"],
        ["ulvia/cms.authoring", "1.2.0", "sha256:040e4e0346f615f592d46d1cbe685958074afa2f65f9d833a972f45bbda981e4"],
        ["ulvia/cms.authoring", "1.2.1", "sha256:33a8ba7cd237c000bb3aea507298268525a976253f06517cea0817e178b09b0d"],
        ["ulvia/cms.authoring", "1.2.2", "sha256:a29e5ae5aaf28677e1c9158fabefd6b1f26285bd4ea39e48612d3daa48a9be8c"],
        ["ulvia/cms.authoring", "1.5.0", "sha256:4c986d7100711dfa8282fbe0116ef5ef7fb89a7d7558e6ca4f61c009fa6e17e5"],
        ["ulvia/repository", "1.4.0", "sha256:c2e3601ce24023ba367a8bc7b98d0692364697ecc6e57f25d506b75aa268b907"],
    ] as const) {
        const retained = builds.find((build) =>
            build.implementations.some((pin) => pin.contractId === contractId && pin.version === version),
        );
        expect(retained).toBeDefined();
        expect(retained!.contracts[0]!.digest).toBe(digest);
    }
});

test("Installations 1.8 preserves 1.6 and adds compatible discovery, schema authority and refusal details", async () => {
    const current = (await compileOfficialFeatures()).contracts.find(
        ({ release }) => release.contractId === "ulvia/cms.installations",
    )!;
    const previous = (await compileRetainedFeatures()).find((build) =>
        build.implementations.some((pin) => pin.contractId === "ulvia/cms.installations" && pin.version === "1.6.0"),
    )!.contracts[0]!;
    expect(previous.digest).toBe("sha256:d6e8e6608db7737cd0b64c2d4e47b6dfa33231e345ab798d4e7a8a351b0b73b3");
    expect(current.release.version).toBe("1.8.0");
    expect(compareContractReleases(previous.release, current.release)).toMatchObject({
        validEvolution: true,
        consumerCompatible: true,
        requiredBump: "minor",
        declaredBump: "minor",
    });
    const oldIds = new Set(previous.release.capabilities.map(({ id }) => id));
    expect(current.release.capabilities.filter(({ id }) => oldIds.has(id)).map(({ id }) => id)).toEqual([...oldIds]);
    expect(current.release.capabilities.filter(({ id }) => !oldIds.has(id)).map(({ id }) => id)).toEqual([
        "gateway.schemas.seal",
        "repository.artifacts.get",
        "repository.artifacts.search",
    ]);
});

test("Access 1.2 preserves prior capabilities and adds business events with an opaque ADMIN profile query", async () => {
    const previous = (await compileRetainedFeatures()).find(
        (build) => build.contracts[0]?.release.contractId === "ulvia/cms.access",
    )!.contracts[0]!;
    const current = (await compileOfficialFeatures()).contracts.find(
        ({ release }) => release.contractId === "ulvia/cms.access",
    )!;
    expect(previous.digest).toBe("sha256:da46389a522b67efc617c090109ff2b3c6050a3f9d79ef05a556477d37a28053");
    expect(compareContractReleases(previous.release, current.release)).toMatchObject({
        validEvolution: true,
        consumerCompatible: true,
        requiredBump: "minor",
        declaredBump: "minor",
    });
    const ids = new Set(previous.release.capabilities.map(({ id }) => id));
    expect(current.release.capabilities.filter(({ id }) => ids.has(id))).toEqual([...previous.release.capabilities]);
});

test("Forms 1.x snapshots remain archived without claiming an executable compatibility adapter", async () => {
    const retained = await compileRetainedFeatures();
    expect(
        retained.some((build) => build.implementations.some(({ contractId }) => contractId === "ulvia/cms.forms")),
    ).toBe(false);
});

test("Access 1.1 retains exact definitions and dependencies without acquiring business events", async () => {
    const previous = (await compileRetainedFeatures()).find(
        (build) =>
            build.contracts[0]?.release.contractId === "ulvia/cms.access" &&
            build.contracts[0]?.release.version === "1.1.0",
    )!;
    expect(previous.contracts[0]!.digest).toBe(
        "sha256:873f01fadd4ade91abfc05fd2347c532b3d70bd5c5a6aeb987059f567bc3d9ef",
    );
    expect(previous.contracts[0]!.release.events ?? []).toHaveLength(0);
    expect(previous.implementations[0]!.requires.some((row) => row.contractId === "ulvia/cms.events")).toBe(false);
    const current = (await compileOfficialFeatures()).contracts.find(
        (row) => row.release.contractId === "ulvia/cms.access",
    )!;
    expect(current.release.events!.map((row) => row.id)).toEqual(["account.created", "account.email-verified"]);
    expect(current.release.capabilities).toHaveLength(27);
    expect(compareContractReleases(previous.contracts[0]!.release, current.release)).toMatchObject({
        validEvolution: true,
        consumerCompatible: true,
        requiredBump: "minor",
    });
});
