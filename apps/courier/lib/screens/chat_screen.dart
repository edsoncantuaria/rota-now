import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../widgets/common.dart';

class ChatThreadView extends StatefulWidget {
  const ChatThreadView({super.key, this.orderId});

  final String? orderId;

  @override
  State<ChatThreadView> createState() => _ChatThreadViewState();
}

class _ChatThreadViewState extends State<ChatThreadView> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  bool _sending = false;
  int _lastCount = -1;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _prepare());
  }

  @override
  void didUpdateWidget(covariant ChatThreadView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.orderId != widget.orderId) {
      _lastCount = -1;
      WidgetsBinding.instance.addPostFrameCallback((_) => _prepare());
    }
  }

  Future<void> _prepare() async {
    if (!mounted) return;
    final controller = AppScope.of(context).controller;
    await controller.loadThread(widget.orderId);
    if (!mounted) return;
    await controller.markThreadRead(widget.orderId);
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_sending) return;
    final text = _input.text.trim();
    if (text.isEmpty) return;
    final controller = AppScope.of(context).controller;
    setState(() => _sending = true);
    final result = await controller.sendChat(orderId: widget.orderId, body: text);
    if (!mounted) return;
    setState(() => _sending = false);
    if (result.ok) {
      _input.clear();
      if (result.queued) showSnack(context, AppStrings.of(context)('offline.body'));
    } else {
      showSnack(context, AppStrings.of(context).errorText(result.error));
    }
  }

  void _scrollToBottomSoon() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scroll.hasClients) return;
      _scroll.jumpTo(_scroll.position.maxScrollExtent);
    });
  }

  @override
  Widget build(BuildContext context) {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final messages = controller.messagesFor(widget.orderId);
        final loading = controller.isThreadLoading(widget.orderId) && messages.isEmpty;
        if (messages.length != _lastCount) {
          _lastCount = messages.length;
          _scrollToBottomSoon();
        }
        return Column(
          children: [
            Expanded(
              child: loading
                  ? const Center(child: CircularProgressIndicator())
                  : messages.isEmpty
                      ? Center(
                          child: Text(
                            t('chat.empty'),
                            style: AppText.bodyStyle(context, color: palette.soft),
                          ),
                        )
                      : ListView.builder(
                          key: const Key('chatList'),
                          controller: _scroll,
                          padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                          itemCount: messages.length,
                          itemBuilder: (context, index) => _ChatBubble(message: messages[index]),
                        ),
            ),
            Container(
              decoration: BoxDecoration(
                color: palette.sheet,
                border: Border(top: BorderSide(color: palette.line, width: AppText.hairline)),
              ),
              padding: EdgeInsets.fromLTRB(
                12,
                8,
                8,
                8 + MediaQuery.paddingOf(context).bottom * 0.4,
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('chatInput'),
                      controller: _input,
                      minLines: 1,
                      maxLines: 4,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: InputDecoration(
                        hintText: t('chat.placeholder'),
                        isDense: true,
                      ),
                      onSubmitted: (_) => _send(),
                    ),
                  ),
                  const SizedBox(width: 6),
                  IconButton.filled(
                    key: const Key('chatSend'),
                    onPressed: _sending ? null : _send,
                    icon: const Icon(Icons.send_outlined, size: 18),
                    tooltip: t('chat.send'),
                  ),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}

class _ChatBubble extends StatelessWidget {
  const _ChatBubble({required this.message});

  final ChatMessage message;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final mine = message.fromCourier;
    final background = mine ? palette.route : palette.sheet;
    final foreground = mine ? palette.routeInk : palette.ink;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.78),
        padding: const EdgeInsets.fromLTRB(10, 8, 10, 6),
        decoration: BoxDecoration(
          color: background,
          borderRadius: BorderRadius.circular(AppText.radius),
          border: mine ? null : Border.all(color: palette.line, width: AppText.hairline),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              mine ? t('chat.courier') : t('chat.dispatch'),
              style: AppText.eyebrow(context).copyWith(
                color: mine ? palette.routeInk.withValues(alpha: 0.8) : palette.soft,
                fontSize: 9,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              message.body,
              style: AppText.bodyStyle(context, size: 13.5, color: foreground),
            ),
            const SizedBox(height: 3),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (message.pending) ...[
                  Icon(Icons.schedule, size: 11, color: foreground.withValues(alpha: 0.75)),
                  const SizedBox(width: 3),
                  Text(
                    t('chat.pending'),
                    style: AppText.bodyStyle(
                      context,
                      size: 10,
                      color: foreground.withValues(alpha: 0.75),
                    ),
                  ),
                  const SizedBox(width: 6),
                ],
                Text(
                  formatClock(message.at),
                  style: AppText.monoStyle(
                    context,
                    size: 10,
                    weight: FontWeight.w400,
                    color: foreground.withValues(alpha: 0.75),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class ChatScreen extends StatelessWidget {
  const ChatScreen({super.key, this.orderId, this.orderLabel});

  final String? orderId;
  final String? orderLabel;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(orderLabel ?? t('chat.shift')),
      ),
      body: ChatThreadView(key: ValueKey('chat-${orderId ?? 'shift'}'), orderId: orderId),
    );
  }
}

class ChatTab extends StatefulWidget {
  const ChatTab({super.key});

  @override
  State<ChatTab> createState() => _ChatTabState();
}

class _ChatTabState extends State<ChatTab> {
  String? _selectedOrderId;

  @override
  Widget build(BuildContext context) {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final orders = controller.home?.orders ?? const <CourierOrder>[];
        if (_selectedOrderId != null && !orders.any((o) => o.id == _selectedOrderId)) {
          _selectedOrderId = null;
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 10, 8, 6),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Eyebrow(t('tab.chat')),
                        Text(t('chat.title'), style: AppText.displayStyle(context, size: 20)),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: t('common.retry'),
                    onPressed: () => controller.loadThread(_selectedOrderId),
                    icon: const Icon(Icons.refresh, size: 20),
                  ),
                ],
              ),
            ),
            SizedBox(
              height: 40,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                children: [
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      key: const Key('chatThread-shift'),
                      label: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(t('chat.shift')),
                          if (controller.unreadFor(null) > 0) ...[
                            const SizedBox(width: 4),
                            _UnreadDot(count: controller.unreadFor(null), color: palette.danger),
                          ],
                        ],
                      ),
                      selected: _selectedOrderId == null,
                      onSelected: (_) => setState(() => _selectedOrderId = null),
                    ),
                  ),
                  for (final order in orders)
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        key: Key('chatThread-${order.id}'),
                        label: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(order.label),
                            if (controller.unreadFor(order.id) > 0) ...[
                              const SizedBox(width: 4),
                              _UnreadDot(count: controller.unreadFor(order.id), color: palette.danger),
                            ],
                          ],
                        ),
                        selected: _selectedOrderId == order.id,
                        onSelected: (_) => setState(() => _selectedOrderId = order.id),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 6),
            Expanded(
              child: ChatThreadView(
                key: ValueKey('thread-${_selectedOrderId ?? 'shift'}'),
                orderId: _selectedOrderId,
              ),
            ),
          ],
        );
      },
    );
  }
}

class _UnreadDot extends StatelessWidget {
  const _UnreadDot({required this.count, required this.color});

  final int count;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
    decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(999)),
    child: Text(
      '$count',
      style: AppText.monoStyle(context, size: 9, weight: FontWeight.w700, color: Colors.white),
    ),
  );
}
