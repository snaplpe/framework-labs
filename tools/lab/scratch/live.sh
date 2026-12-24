#!/bin/bash
# live.sh start | live.sh run file.js | live.sh stop
D=/tmp/live
case $1 in
 start) cd /home/claude/labtest; pkill -f 'node live.cjs'; rm -rf $D; nohup node live.cjs > /tmp/live.log 2>&1 & echo $! > /tmp/live.pid; for i in $(seq 1 90); do [ -f $D/ready ] && break; sleep 1; done; [ -f $D/ready ] && echo ready || tail -5 /tmp/live.log;;
 run) n=1; while [ -f $D/$n.js ]; do n=$((n+1)); done; cp $2 $D/$n.js.t && mv $D/$n.js.t $D/$n.js; for i in $(seq 1 2400); do [ -f $D/$n.out ] && break; sleep 0.2; done; cat $D/$n.out; grep CONSOLE /tmp/live.log | tail -3 | cut -c1-600;;
 stop) kill $(cat /tmp/live.pid);;
esac
