package com.campuswall.qa.support;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/**
 * 零依赖用例框架（质量门禁 G3 / G4 的执行载体）。
 * <p>用例以「编号 + 覆盖条目 + 断言体」登记，执行后输出门禁脚本可解析的结果行：
 * {@code TC|用例编号|覆盖条目|PASS|说明}，并写出 SUMMARY 汇总行。</p>
 */
public final class TestKit {

    /** 单条用例结果。 */
    public record Result(String id, String evidence, boolean passed, String message) {
    }

    private record CaseDef(String id, String evidence, Runnable body) {
    }

    private final List<CaseDef> cases = new ArrayList<>();

    /** 登记一条用例。 */
    public TestKit add(String id, String evidence, Runnable body) {
        cases.add(new CaseDef(id, evidence, body));
        return this;
    }

    /** 顺序执行全部已登记用例，单条失败不影响其余用例。 */
    public List<Result> run() {
        List<Result> results = new ArrayList<>();
        for (CaseDef c : cases) {
            try {
                c.body().run();
                results.add(new Result(c.id(), c.evidence(), true, "ok"));
            } catch (Throwable ex) {
                results.add(new Result(c.id(), c.evidence(), false, ex.getClass().getSimpleName() + ": " + ex.getMessage()));
            }
        }
        return results;
    }

    /** 写结果文件并输出汇总，返回进程退出码。 */
    public static int report(List<Result> results, Path reportFile, String suiteName) throws IOException {
        StringBuilder sb = new StringBuilder();
        int failed = 0;
        for (Result r : results) {
            if (!r.passed()) {
                failed++;
            }
            sb.append("TC|").append(r.id()).append('|').append(r.evidence()).append('|')
                    .append(r.passed() ? "PASS" : "FAIL").append('|').append(r.message()).append('\n');
        }
        sb.append("SUMMARY|").append(results.size()).append('|').append(results.size() - failed).append('|').append(failed).append('\n');

        Path parent = reportFile.toAbsolutePath().getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        Files.writeString(reportFile, sb.toString(), StandardCharsets.UTF_8);

        System.out.println("[G3] 套件: " + suiteName + "，用例数: " + results.size()
                + "，通过: " + (results.size() - failed) + "，失败: " + failed);
        for (Result r : results) {
            if (!r.passed()) {
                System.out.println("[G3] FAIL " + r.id() + " -> " + r.message());
            }
        }
        return failed == 0 ? 0 : 1;
    }

    public static void assertEquals(Object expected, Object actual, String message) {
        boolean same = expected == null ? actual == null : expected.equals(actual);
        if (!same) {
            throw new AssertionError(message + "（期望=" + expected + "，实际=" + actual + "）");
        }
    }

    public static void assertTrue(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }

    public static void assertFalse(boolean condition, String message) {
        assertTrue(!condition, message);
    }

    public static void assertNotNull(Object value, String message) {
        if (value == null) {
            throw new AssertionError(message + "（实际为 null）");
        }
    }

    /** 断言抛出指定异常类型，返回异常实例。 */
    public static <T extends Throwable> T assertThrows(Class<T> type, Runnable body, String message) {
        try {
            body.run();
        } catch (Throwable ex) {
            if (type.isInstance(ex)) {
                return type.cast(ex);
            }
            throw new AssertionError(message + "（期望异常=" + type.getSimpleName() + "，实际=" + ex.getClass().getSimpleName() + "）");
        }
        throw new AssertionError(message + "（未抛出异常）");
    }
}
