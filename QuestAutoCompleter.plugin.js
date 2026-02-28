/**
 * @name QuestAutoCompleter
 * @invite nobody
 * @authorId nobodyimportant
 * @version 0.1.0
 * @description Automatically tries to complete available Discord Quests (video / play / stream spoof). Based on public snippets. Use at your own risk.
 * @website https://example.com
 * @source https://example.com
 */

module.exports = class QuestAutoCompleter {

    start() {
        // ────────────────────────────────────────────────
        // Your original code — cleaned up a bit + safety
        // ────────────────────────────────────────────────

        console.log("[QuestAutoCompleter] Looking for active quests...");

        let wpRequire;
        try {
            delete window.$; // sometimes people have jQuery messing things up
            wpRequire = webpackChunkdiscord_app.push([[Symbol()], {}, r => r]);
            webpackChunkdiscord_app.pop();
        } catch (err) {
            console.error("[QuestAutoCompleter] Failed to get webpack require", err);
            return;
        }

        const findStore = (filter) => {
            const modules = Object.values(wpRequire.c);
            const found = modules.find(m => m?.exports && filter(m.exports));
            return found ? found.exports : null;
        };

        let ApplicationStreamingStore = findStore(x => x?.A?.__proto__?.getStreamerActiveStreamMetadata)?.A;
        let RunningGameStore         = findStore(x => x?.Ay?.getRunningGames)?.Ay;
        let QuestsStore              = findStore(x => x?.A?.__proto__?.getQuest)?.A;
        let ChannelStore             = findStore(x => x?.A?.__proto__?.getAllThreadsForParent)?.A;
        let GuildChannelStore        = findStore(x => x?.Ay?.getSFWDefaultChannel)?.Ay;
        let FluxDispatcher           = findStore(x => x?.h?.__proto__?.flushWaitQueue)?.h;
        let api                      = findStore(x => x?.Bo?.get)?.Bo;

        if (!QuestsStore || !api || !FluxDispatcher) {
            console.error("[QuestAutoCompleter] Missing one or more core modules. Discord probably updated webpack.");
            return;
        }

        const supportedTasks = ["WATCH_VIDEO", "PLAY_ON_DESKTOP", "STREAM_ON_DESKTOP", "PLAY_ACTIVITY", "WATCH_VIDEO_ON_MOBILE"];

        let quests = [...QuestsStore.quests.values()].filter(x =>
            x.userStatus?.enrolledAt &&
            !x.userStatus?.completedAt &&
            new Date(x.config.expiresAt).getTime() > Date.now() &&
            supportedTasks.some(y => Object.keys((x.config.taskConfig ?? x.config.taskConfigV2 ?? {}).tasks ?? {}).includes(y))
        );

        const isApp = typeof DiscordNative !== "undefined";

        if (quests.length === 0) {
            console.log("[QuestAutoCompleter] No active, incomplete, supported quests found.");
            return;
        }

        console.log(`[QuestAutoCompleter] Found ${quests.length} quest(s) to attempt.`);

        const doJob = () => {
            const quest = quests.shift(); // ← using shift instead of pop (order doesn't really matter)
            if (!quest) {
                console.log("[QuestAutoCompleter] All queued quests processed.");
                return;
            }

            const applicationId = quest.config.application?.id;
            const applicationName = quest.config.application?.name || "???";
            const questName = quest.config.messages?.questName || "Unnamed quest";

            const taskConfig = quest.config.taskConfig ?? quest.config.taskConfigV2 ?? {};
            const taskName = supportedTasks.find(t => taskConfig.tasks?.[t] != null);

            if (!taskName) {
                console.warn(`[QuestAutoCompleter] No supported task found for ${questName}`);
                doJob();
                return;
            }

            const secondsNeeded = taskConfig.tasks[taskName].target;
            let secondsDone = quest.userStatus?.progress?.[taskName]?.value ?? 0;

            console.log(`[QuestAutoCompleter] Starting → ${questName} (${taskName})  ${secondsDone}/${secondsNeeded}s`);

            if (taskName === "WATCH_VIDEO" || taskName === "WATCH_VIDEO_ON_MOBILE") {
                // ─── Video simulation ───────────────────────────────
                const maxFuture = 10;
                const speed = 7;
                const interval = 1.2; // slightly randomized feel

                const enrolledAt = new Date(quest.userStatus.enrolledAt).getTime();

                let completed = false;

                const tick = async () => {
                    while (true) {
                        const maxAllowed = Math.floor((Date.now() - enrolledAt) / 1000) + maxFuture;
                        const diff = maxAllowed - secondsDone;

                        if (diff < speed) break;

                        const timestamp = Math.min(secondsNeeded, secondsDone + speed + Math.random() * 0.8);

                        try {
                            const res = await api.post({
                                url: `/quests/${quest.id}/video-progress`,
                                body: { timestamp }
                            });
                            if (res?.body?.completed_at) completed = true;
                            secondsDone = timestamp;
                        } catch (e) {
                            console.warn("[QuestAutoCompleter] video-progress failed", e);
                        }

                        if (secondsDone >= secondsNeeded) break;

                        await new Promise(r => setTimeout(r, interval * 1000));
                    }

                    if (!completed && secondsDone >= secondsNeeded - 3) {
                        try {
                            await api.post({
                                url: `/quests/${quest.id}/video-progress`,
                                body: { timestamp: secondsNeeded }
                            });
                        } catch {}
                    }

                    console.log(`[QuestAutoCompleter] Video quest finished → ${questName}`);
                    doJob();
                };

                tick();
                console.log(`[QuestAutoCompleter] Spoofing video watch for "${questName}" ...`);

            } else if (taskName === "PLAY_ON_DESKTOP" || taskName === "STREAM_ON_DESKTOP") {
                if (!isApp) {
                    console.warn(`[QuestAutoCompleter] ${taskName} usually requires Discord Desktop app (not browser)`);
                    doJob();
                    return;
                }

                // ─── Fake game / stream logic ───────────────────────
                api.get({ url: `/applications/public?application_ids=${applicationId}` })
                    .then(res => {
                        const appData = res.body?.[0];
                        if (!appData) {
                            console.warn("[QuestAutoCompleter] Could not fetch app data");
                            doJob();
                            return;
                        }

                        const exeName = appData.executables?.find(x => x.os === "win32")?.name?.replace(/>/g,"") ?? appData.name.replace(/[\/\\:*?"<>|]/g,"");
                        const fakePID = Math.floor(Math.random() * 30000) + 1000;

                        const fakeGame = {
                            cmdLine: `C:\\Program Files\\${appData.name}\\${exeName}`,
                            exeName,
                            exePath: `c:/program files/${appData.name.toLowerCase()}/${exeName}`,
                            hidden: false,
                            isLauncher: false,
                            id: applicationId,
                            name: appData.name,
                            pid: fakePID,
                            pidPath: [fakePID],
                            processName: appData.name,
                            start: Date.now(),
                        };

                        if (taskName === "PLAY_ON_DESKTOP") {
                            const origGetRunningGames = RunningGameStore.getRunningGames;
                            const origGetGameForPID    = RunningGameStore.getGameForPID;

                            RunningGameStore.getRunningGames = () => [fakeGame];
                            RunningGameStore.getGameForPID = pid => pid === fakePID ? fakeGame : null;

                            FluxDispatcher.dispatch({
                                type: "RUNNING_GAMES_CHANGE",
                                removed: RunningGameStore.getRunningGames(),
                                added: [fakeGame],
                                games: [fakeGame]
                            });

                            const onHeartbeat = data => {
                                const progress = quest.config.configVersion === 1
                                    ? data.userStatus.streamProgressSeconds
                                    : Math.floor(data.userStatus.progress?.PLAY_ON_DESKTOP?.value ?? 0);

                                console.log(`[QuestAutoCompleter] Play progress: ${progress}/${secondsNeeded}`);

                                if (progress >= secondsNeeded) {
                                    console.log(`[QuestAutoCompleter] Quest completed → ${questName}`);
                                    RunningGameStore.getRunningGames = origGetRunningGames;
                                    RunningGameStore.getGameForPID = origGetGameForPID;
                                    FluxDispatcher.dispatch({ type: "RUNNING_GAMES_CHANGE", removed: [fakeGame], added: [], games: [] });
                                    FluxDispatcher.unsubscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);
                                    doJob();
                                }
                            };

                            FluxDispatcher.subscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);
                            console.log(`[QuestAutoCompleter] Spoofed game → ${applicationName}. Keep Discord open ~${Math.ceil((secondsNeeded - secondsDone)/60)} min`);

                        } else { // STREAM_ON_DESKTOP
                            const origGetStreamer = ApplicationStreamingStore.getStreamerActiveStreamMetadata;
                            ApplicationStreamingStore.getStreamerActiveStreamMetadata = () => ({
                                id: applicationId,
                                pid: fakePID,
                                sourceName: null
                            });

                            const onHeartbeat = data => {
                                const progress = quest.config.configVersion === 1
                                    ? data.userStatus.streamProgressSeconds
                                    : Math.floor(data.userStatus.progress?.STREAM_ON_DESKTOP?.value ?? 0);

                                console.log(`[QuestAutoCompleter] Stream progress: ${progress}/${secondsNeeded}`);

                                if (progress >= secondsNeeded) {
                                    console.log(`[QuestAutoCompleter] Quest completed → ${questName}`);
                                    ApplicationStreamingStore.getStreamerActiveStreamMetadata = origGetStreamer;
                                    FluxDispatcher.unsubscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);
                                    doJob();
                                }
                            };

                            FluxDispatcher.subscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);
                            console.log(`[QuestAutoCompleter] Spoofed stream → ${applicationName}. Stream something in VC ~${Math.ceil((secondsNeeded - secondsDone)/60)} min (need ≥1 other person in VC)`);
                        }
                    })
                    .catch(e => {
                        console.error("[QuestAutoCompleter] App fetch failed", e);
                        doJob();
                    });

            } else if (taskName === "PLAY_ACTIVITY") {
                // ─── Activity in VC ─────────────────────────────────
                let channel = ChannelStore.getSortedPrivateChannels()?.[0];
                if (!channel?.id) {
                    const guilds = Object.values(GuildChannelStore.getAllGuilds() ?? {});
                    const vc = guilds.find(g => g?.VOCAL?.length > 0)?.VOCAL?.[0];
                    channel = vc;
                }

                if (!channel?.id) {
                    console.warn("[QuestAutoCompleter] No voice channel found for PLAY_ACTIVITY");
                    doJob();
                    return;
                }

                const streamKey = `call:${channel.id}:1`;

                const heartbeatLoop = async () => {
                    while (true) {
                        try {
                            const res = await api.post({
                                url: `/quests/${quest.id}/heartbeat`,
                                body: { stream_key: streamKey, terminal: false }
                            });

                            const progress = res.body?.progress?.PLAY_ACTIVITY?.value ?? 0;
                            console.log(`[QuestAutoCompleter] Activity progress: ${progress}/${secondsNeeded}`);

                            if (progress >= secondsNeeded) {
                                await api.post({
                                    url: `/quests/${quest.id}/heartbeat`,
                                    body: { stream_key: streamKey, terminal: true }
                                }).catch(()=>{});
                                console.log(`[QuestAutoCompleter] Quest completed → ${questName}`);
                                break;
                            }
                        } catch (e) {
                            console.warn("[QuestAutoCompleter] Heartbeat failed", e);
                        }

                        await new Promise(r => setTimeout(r, 18 * 1000 + Math.random() * 4000));
                    }
                    doJob();
                };

                heartbeatLoop();
            }
        };

        doJob();
    }

    stop() {
        console.log("[QuestAutoCompleter] Plugin stopped.");
    }

    onSwitch() {} // optional
};