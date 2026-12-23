package com.campuswall.qa;

import com.campuswall.qa.support.TestKit;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/**
 * 用例总入口（质量门禁 G3 的调用点）。
 * 用法：{@code java -cp out/main;out/test com.campuswall.qa.AllTests out/gate/test-report.txt}
 */
public final class AllTests {

    private AllTests() {
    }

    public static void main(String[] args) throws IOException {
        Path report = Path.of(args.length > 0 ? args[0] : "out/gate/test-report.txt");
        List<TestKit.Result> results = new ArrayList<>();
        results.addAll(new QaPipelineTest().run());
        results.addAll(new SupportServiceTest().run());
        results.addAll(new IntegrationTest().run());
        int code = TestKit.report(results, report, "问答编排 + 支撑服务");
        System.out.println(code == 0 ? "== 用例全部通过 ==" : "== 用例存在失败 ==");
        System.exit(code);
    }
}
